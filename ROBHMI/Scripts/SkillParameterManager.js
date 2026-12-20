/* Generic native TwinCAT form. Reads on load; writes only from Save parameters. */
(function(global){
    'use strict';
    const forms=new WeakMap();
    const clone=value=>JSON.parse(JSON.stringify(value));
    let nextId=0;
    const terminal=new Set([0,100,110,120,130,'IDLE','COMPLETED','ABORTED','FAILED','REJECTED']);
    function get(value,path){return path.split('.').reduce((v,k)=>v&&Object.prototype.hasOwnProperty.call(v,k)?v[k]:undefined,value);}
    function put(value,path,next){const keys=path.split('.'),last=keys.pop(),parent=keys.reduce((v,k)=>v&&v[k],value);if(!parent||!Object.prototype.hasOwnProperty.call(parent,last))throw Error('PLC parameter missing: '+path);parent[last]=next;}
    function read(symbol){return new Promise((resolve,reject)=>{
        let done=false;const timer=setTimeout(()=>finish(Error('PLC read timed out.')),5000);
        const finish=(error,value)=>{if(done)return;done=true;clearTimeout(timer);error?reject(error):resolve(value);};
        try{TcHmi.Symbol.readEx2(symbol,d=>d&&d.error===TcHmi.Errors.NONE&&d.value!=null?finish(null,d.value):finish(Error('PLC symbol unavailable: '+symbol)));}catch(e){finish(e);}
    });}
    function write(symbol,value){return new Promise((resolve,reject)=>{
        let done=false;const timer=setTimeout(()=>finish(Error('Write outcome unknown. Reload before trying again.')),5000);
        const finish=error=>{if(done)return;done=true;clearTimeout(timer);error?reject(error):resolve();};
        try{TcHmi.Symbol.writeEx(symbol,value,d=>finish(!d||d.error!==TcHmi.Errors.NONE?Error('PLC write not confirmed. Reload before trying again.'):null));}catch(e){finish(e);}
    });}
    function idle(execution){const s=execution&&execution.stExecution;return !!s&&(s.bValid===false||(s.bValid===true&&terminal.has(typeof s.eState==='string'?s.eState.split('.').pop():s.eState)));}
    function seconds(raw){
        if(typeof raw==='number'&&Number.isFinite(raw))return raw/1000;
        const m=typeof raw==='string'&&/^P(?:(\d+)D)?T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/.exec(raw);
        if(!m||!m.slice(1).some(Boolean))throw Error('Unsupported PLC TIME representation.');
        return Number(m[1]||0)*86400+Number(m[2]||0)*3600+Number(m[3]||0)*60+Number(m[4]||0);
    }
    function decode(field,raw){
        if(field.kind==='time')return seconds(raw);
        if(field.kind==='enum'){
            const option=field.options.find(o=>o.value===raw||o.name===String(raw).split(/[:.]/).pop());
            if(!option)throw Error('Unknown enum value: '+field.path);return option.value;
        }
        if(field.kind==='boolean'&&typeof raw==='boolean'||field.kind==='string'&&typeof raw==='string'||field.kind==='number'&&typeof raw==='number'&&Number.isFinite(raw))return raw;
        throw Error('PLC parameter type mismatch: '+field.path);
    }
    function encode(field,value,raw){
        if(field.kind==='time')return typeof raw==='string'?'PT'+value+'S':Math.round(value*1000);
        if(field.kind==='enum'&&typeof raw==='string'){const name=field.options.find(o=>o.value===value).name;return raw.replace(/[^:.]+$/,name);}
        return value;
    }
    function valuesOf(schema,data){return Object.fromEntries(schema.fields.map(f=>[f.path,decode(f,get(data,f.path))]));}
    function validate(schema,values){
        schema.fields.forEach(f=>{
            const v=values[f.path];
            if(f.visibleWhen&&values[f.visibleWhen.path]!==f.visibleWhen.equals)return;
            if(f.kind==='string'&&(typeof v!=='string'||v.length>f.maxLength||/[^\x20-\x7e]/.test(v)))throw Error(f.label+': use up to '+f.maxLength+' printable ASCII characters.');
            if(f.kind==='boolean'&&typeof v!=='boolean')throw Error(f.label+': select Yes or No.');
            if(f.kind==='enum'&&!f.options.some(o=>o.value===v))throw Error(f.label+': select a valid option.');
            if(['number','time'].includes(f.kind)&&(!Number.isFinite(v)||v<f.min||v>f.max||f.exclusiveMin&&v===f.min))throw Error(f.label+': value outside the permitted range.');
            if(f.integer&&!Number.isInteger(v))throw Error(f.label+': enter an integer.');
            if(f.kind==='time'&&!Number.isInteger(v*1000)&&Math.abs(v*1000-Math.round(v*1000))>1e-6)throw Error(f.label+': TIME supports milliseconds.');
        });
        if(schema.validate)schema.validate(values);
    }
    function same(a,b){return JSON.stringify(a)===JSON.stringify(b);}
    function find(owner,suffix){const el=owner.getElement().find('[id$="'+suffix+'"]');return el.length?TcHmi.Controls.get(el.attr('id')):null;}
    function current(f){const c=global.RobitfExecutionManager.parameterContext(f.owner);return !f.detached&&c&&f.context&&c.key===f.context.key&&c.generation===f.context.generation&&c.parameterPath===f.context.parameterPath&&c.schema===f.context.schema;}
    function message(f,text){const c=find(f.owner,'SkillParameterMessage');if(c)c.setText(text);}
    function render(f){
        if(f.detached)return;
        const allowed=current(f)&&global.RobitfExecutionManager.canEditParameters(f.owner,f.context);
        f.groups.forEach(group=>{
            let visible=0;
            group.fields.forEach(item=>{
                const condition=item.field.visibleWhen,show=!condition||f.values[condition.path]===condition.equals;
                item.pair.getElement()[0].style.display=show?'':'none';if(show)visible++;
                item.input.setIsEnabled(!!f.loaded&&!f.busy&&!!allowed);
            });
            group.control.getElement()[0].style.display=visible?'':'none';
        });
        const save=find(f.owner,'SkillParameterSave'),reload=find(f.owner,'SkillParameterReload');
        if(save)save.setIsEnabled(!!f.loaded&&!!f.dirty&&!f.busy&&!!allowed);
        if(reload)reload.setIsEnabled(!f.busy&&!!current(f));
        if(global.HmiResponsiveLayout)global.HmiResponsiveLayout.refresh();
    }
    function control(f,parent,type,attrs){
        const c=TcHmi.ControlFactory.createEx('TcHmi.Controls.'+type,parent.getId()+'_Parameter_'+(++nextId),{
            'data-tchmi-left':0,'data-tchmi-top':0,'data-tchmi-right':0,'data-tchmi-width-mode':'Parent',...attrs
        },parent);
        if(!c)throw Error('Cannot create parameter control: '+type);parent.addChild(c);return c;
    }
    function grid(f,parent,kind){const c=control(f,parent,'System.TcHmiGridContainer',{
        'data-tchmi-height':1,'data-tchmi-height-mode':'Value','data-tchmi-grid-layout':{gridTemplateColumns:'minmax(0,1fr)',gridAutoFlow:'Row',overflowX:'Visible',overflowY:'Visible'}
    });c.getElement()[0].setAttribute('data-hmi-layout-grid',kind);return c;}
    function text(f,parent,value,kind,classes){const c=control(f,parent,'Beckhoff.TcHmiTextblock',{
        'data-tchmi-height':36,'data-tchmi-height-mode':'Value','data-tchmi-text':value,'data-tchmi-word-wrap':true,
        'data-tchmi-text-horizontal-alignment':kind==='title'?'Center':'Right','data-tchmi-text-vertical-alignment':'Center','data-tchmi-class-names':classes
    });c.getElement()[0].setAttribute('data-hmi-layout-cell',kind);return c;}
    function inputValue(item){return item.field.kind==='boolean'?item.input.getSelectedId()===1:item.field.kind==='enum'?item.input.getSelectedId():item.field.kind==='string'?item.input.getText():item.input.getValue();}
    function collect(f){return Object.fromEntries(f.fields.map(item=>[item.field.path,inputValue(item)]));}
    function change(f,item){if(f.syncing||!f.loaded||f.busy||!current(f))return;f.edited.add(item.field.path);f.values[item.field.path]=inputValue(item);f.dirty=!same(f.values,f.baselineValues);f.revision++;message(f,f.dirty?'Unsaved parameter changes.':'');render(f);}
    function build(f){
        const mount=find(f.owner,'SkillParameterFields');
        if(!mount)throw Error('Parameter form mount unavailable.');
        const groups=new Map();
        f.schema.fields.forEach(field=>{
            let group=groups.get(field.group||'Parameters');
            if(!group){const c=grid(f,mount,'section');text(f,c,field.group||'Parameters','title',['hmi-title']);group={control:c,fields:[]};groups.set(field.group||'Parameters',group);f.groups.push(group);}
            const pair=grid(f,group.control,'pair');text(f,pair,field.label+(field.unit?' ('+field.unit+')':''),'row',['hmi-label']);
            const type=field.kind==='string'?'TcHmiTextbox':['enum','boolean'].includes(field.kind)?'TcHmiCombobox':'TcHmiNumericInput';
            const attrs={'data-tchmi-height':44,'data-tchmi-height-mode':'Value','data-tchmi-is-enabled':false,'data-tchmi-class-names':['hmi-value']};
            if(type==='TcHmiNumericInput'){attrs['data-tchmi-min-value']=field.min;attrs['data-tchmi-max-value']=field.max;attrs['data-tchmi-decimal-digits']=field.integer?0:field.kind==='time'?3:4;attrs['data-tchmi-input-processing-point']='Change';}
            if(type==='TcHmiCombobox'){attrs['data-tchmi-allow-text-input']=false;attrs['data-tchmi-src-data']=(field.kind==='boolean'?[{name:'No',value:0},{name:'Yes',value:1}]:field.options).map(o=>({id:o.value,text:o.name,value:o.value}));}
            if(field.help)attrs['data-tchmi-tooltip']=field.help;
            const input=control(f,pair,'Beckhoff.'+type,attrs);input.getElement()[0].setAttribute('data-hmi-layout-cell','row');
            const item={field,pair,input};group.fields.push(item);f.fields.push(item);
            const event=type==='TcHmiCombobox'?'.onSelectionChanged':type==='TcHmiTextbox'?'.onTextChanged':'.onValueChanged';
            f.disposers.push(TcHmi.EventProvider.register(input.getId()+event,()=>change(f,item)));
        });
    }
    function populate(f,data){
        f.values=valuesOf(f.schema,data);f.baselineValues=clone(f.values);f.baseline=clone(data);f.syncing=true;
        try{f.fields.forEach(item=>{const value=f.values[item.field.path];if(item.field.kind==='boolean')item.input.setSelectedId(value?1:0);else if(item.field.kind==='enum')item.input.setSelectedId(value);else if(item.field.kind==='string')item.input.setText(value);else item.input.setValue(value);});}
        finally{f.syncing=false;}
        // Preserve the PLC's full precision in untouched fields, even if a
        // NumericInput displays fewer decimal digits than the stored LREAL.
        f.displayValues=collect(f);f.edited.clear();
        f.loaded=true;f.dirty=false;
    }
    const memberKeys=f=>[...new Set(f.schema.fields.map(field=>field.path.split('.')[0]))];
    const parameterSymbol=(f,member)=>'%s%'+f.context.parameterPath+(member?'.'+member:'')+'%/s%';
    async function readData(f){
        if(f.schema.storage!=='members')return read(parameterSymbol(f));
        const keys=memberKeys(f),values=await Promise.all(keys.map(key=>read(parameterSymbol(f,key))));
        return Object.fromEntries(keys.map((key,i)=>[key,values[i]]));
    }
    async function load(f){
        if(f.busy||!current(f))return;
        f.busy=true;render(f);message(f,'Loading skill parameters…');
        try{const data=await readData(f);if(!current(f))return;populate(f,data);message(f,'');}
        catch(e){if(current(f)){f.loaded=false;message(f,e.message);}}
        finally{f.busy=false;render(f);}
    }
    async function guard(f){
        if(!current(f)||!global.RobitfExecutionManager.canEditParameters(f.owner,f.context))throw Error('Parameter editing is unavailable or the skill is active.');
        const path=f.context.path;
        const [component,execution,mailbox]=await Promise.all(['COMPONENT_S','EXECUTABLE_V2_S','EXECUTABLE_V2_C'].map(k=>read('%s%'+path+'.HMI_'+k+'%/s%')));
        if(!current(f)||component?.stStatus?.stIdentity?.nComponentId!==f.context.componentId||component.bControlEnabled!==true||!idle(execution)||
            !['bExecute','bPause','bResume','bAbort'].every(k=>mailbox[k]===false))throw Error('Skill identity, idle state or control permission changed.');
    }
    async function save(owner){
        const f=forms.get(owner);if(!f||f.busy||!f.loaded||!current(f))return;
        try{
            f.fields.forEach(item=>{const value=inputValue(item),path=item.field.path;if(f.edited.has(path)||!same(value,f.displayValues[path]))f.values[path]=value;});
            validate(f.schema,f.values);
        }catch(e){message(f,e.message);return;}
        if(same(f.values,f.baselineValues)){f.dirty=false;render(f);return;}
        const wanted=clone(f.values),revision=f.revision;f.busy=true;render(f);message(f,'Saving parameters…');
        let issued=false;
        try{
            await guard(f);
            const live=await readData(f);
            if(!same(valuesOf(f.schema,live),f.baselineValues))throw Error('PLC parameters changed externally. Reload before saving.');
            const payload=clone(live);
            f.schema.fields.forEach(field=>{if(!same(wanted[field.path],f.baselineValues[field.path]))put(payload,field.path,encode(field,wanted[field.path],get(live,field.path)));});
            await guard(f);
            if(!current(f)||revision!==f.revision)throw Error('Skill selection or parameter values changed; nothing saved.');
            if(f.schema.storage==='members'){
                // Never serialize a complete FB (interfaces, permits and feedback are not parameters).
                // Separate VAR_INPUT writes are not transactional; stop on the first failure.
                const expected=clone(live);
                for(const key of memberKeys(f).filter(k=>!same(payload[k],live[k]))){
                    await guard(f);
                    if(!current(f)||revision!==f.revision)throw Error('Skill selection or parameter values changed.');
                    if(!same(valuesOf(f.schema,await readData(f)),valuesOf(f.schema,expected)))throw Error('PLC parameters changed externally. Reload before saving.');
                    issued=true;await write(parameterSymbol(f,key),payload[key]);
                    expected[key]=clone(payload[key]);
                }
            }else{issued=true;await write(parameterSymbol(f),payload);}
            const actual=await readData(f);
            if(!current(f))return;
            if(!same(valuesOf(f.schema,actual),wanted))throw Error('Saved values could not be verified. Reload before trying again.');
            populate(f,actual);message(f,'Parameters saved in the running PLC.');
        }catch(e){if(current(f)){if(issued)f.loaded=false;message(f,(issued&&f.schema.storage==='members'?'Member write incomplete or unverified; some parameters may already be saved. Reload before trying again. ':'')+e.message);}}
        finally{f.busy=false;render(f);}
    }
    function reload(owner){const f=forms.get(owner);if(f&&!f.busy){if(f.dirty&&!window.confirm('Discard unsaved parameter changes and reload?'))return;load(f);}}
    function bind(owner){
        if(!owner||forms.has(owner))return;
        const f={owner,context:null,schema:null,fields:[],groups:[],disposers:[],values:{},edited:new Set(),revision:0,loaded:false,dirty:false,busy:false,detached:false};forms.set(owner,f);
        let tries=0;
        function connect(){
            if(f.detached)return;
            const context=global.RobitfExecutionManager.parameterContext(owner);
            if(!context||!find(owner,'SkillParameterFields')){if(++tries<40)setTimeout(connect,50);else{message(f,'No parameter configuration for this skill.');render(f);}return;}
            f.context=context;f.schema=global.RobitfSkillParameterSchemas?.[context.schema];
            if(!f.schema){if(++tries<40)setTimeout(connect,50);else{message(f,'No parameter fields registered for this skill: '+context.schema);render(f);}return;}
            try{find(owner,'SkillParameterTitle').setText(f.schema.label);build(f);load(f);}catch(e){message(f,e.message);}
            f.timer=setInterval(()=>render(f),500);
        }
        TcHmi.EventProvider.register(owner.getId()+'.onDetached',event=>{f.detached=true;clearInterval(f.timer);f.disposers.forEach(d=>{if(typeof d==='function')d();});forms.delete(owner);event.destroy();});
        setTimeout(connect,0);
    }
    global.RobitfSkillParameterManager=Object.freeze({bind,save,reload,validate,decode,encode,valuesOf,idle});
})(window);
