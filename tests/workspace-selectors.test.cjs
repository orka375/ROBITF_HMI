const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.join(__dirname,'../ROBHMI');
const flush=async()=>{for(let i=0;i<40;i++)await Promise.resolve();};

function harness(jog){
    const events=new Map(),timers=new Map(),controls=new Map();let timerId=0;
    let diagnostics;
    const element={id:'Workspace',setAttribute(k,v){this[k]=v;},getAttribute(k){return this[k]??null;},closest(selector){return selector.includes('workspace')?this:null;}};
    function control(id){
        if(controls.has(id))return controls.get(id);
        const node={...element};
        const c={id,getValue(){return this.value??0;},setValue(value){this.value=value;},setIsEnabled(value){this.enabled=value;},selected:null,data:[],updates:0,text:'',children:[],getId(){return id;},
            getElement(){return {0:node,find(selector){return {length:1,attr:()=>selector.match(/id\$="([^"]+)"/)[1]};}};},
            getText(){return this.text;},setText(value){this.text=value;},setSrcData(value){this.data=value;this.updates++;this.selected=null;},
            getSelectedId(){return this.selected;},setSelectedId(id){this.selected=id;events.get(this.id+'.onSelectionChanged')?.();},
            getSelectedRowValue(){return null;},setSelectedRowIndex(){},addChild(c){this.children.push(c);},removeChild(c){this.children=this.children.filter(x=>x!==c);},destroy(){}};
        controls.set(id,c);return c;
    }
    class Symbol{watch(){return ()=>{};}isDestroyed(){return false;}destroy(){}}
    Symbol.readEx2=(symbol,callback)=>{
        if(symbol==='%s%ADS.PLC1.GVL.Jog.HMI_JOG_C%/s%')return callback({error:0,value:jog});
        const match=symbol.match(/GVL\.(\w+)\.HMI_/),id={Alpha:10,Charlie:20,Gripper:11,Emag:21,Robot:30,UnitComm:31,Motion:32,Safety:33}[match?.[1]]||1;
        callback({error:0,value:{stStatus:{stIdentity:{nComponentId:id}}}});
    };
    const TcHmi={Errors:{NONE:0},Symbol,Controls:{get:control},EventProvider:{register(name,fn){events.set(name,fn);return ()=>events.delete(name);}},
        ControlFactory:{createEx:(type,id,attrs)=>Object.assign(control(id),{attrs})}};
    const window={RobitfDiagnosticsManager:{subscribe(fn){diagnostics=fn;return ()=>{diagnostics=null;};}},
        RobitfDeviceCatalog:{JOG:{group:'Features',parameters:['COMPONENT_PATH','JOG_C'],url:'jog'},COMMUNICATION:{group:'Features',parameters:['COMPONENT_PATH'],url:'communication'},DEVICE:{group:'Devices',parameters:['COMPONENT_PATH','COMPONENT_C'],url:'device'}},
        RobitfExecutionCatalog:{SKILL:{url:'skill'}},RobitfRequestManager:{executionId:BigInt}};
    for(const type of ['UNITCOMMUNICATION','MOTIONMANAGER','ROBOTSAFETY']){
        window.RobitfDeviceCatalog[type]={group:'Features',parameters:['COMPONENT_PATH'],url:type};
    }
    const context={window,TcHmi,document:{documentElement:{contains:()=>true}},console,
        setTimeout(fn,ms){timers.set(++timerId,{fn,ms});return timerId;},clearTimeout(id){timers.delete(id);}};
    for(const name of ['DeviceManager','ExecutionManager'])vm.runInNewContext(fs.readFileSync(path.join(root,'Scripts/'+name+'.js'),'utf8'),context);
    const device=window.RobitfDeviceManager,execution=window.RobitfExecutionManager,owner=control('Workspace');
    for(const [key,id,unitId,category]of [['Alpha',10,10,'UNIT'],['Charlie',20,20,'UNIT'],['Gripper',11,10,'TOOL'],['Emag',21,20,'TOOL']])
        device.register({key,label:key,type:'DEVICE',path:'ADS.PLC1.GVL.'+key,expectedId:id,unitId,category,
            features:key==='Alpha'?[jog?{type:'JOG',label:'Jog',path:'ADS.PLC1.GVL.Jog',expectedId:1}:{type:'COMMUNICATION',label:'Comm',path:'ADS.PLC1.GVL.Comm',expectedId:1}]:[]});
    async function run(ms){for(const [id,timer]of [...timers])if(timer.ms===ms){timers.delete(id);timer.fn();}await flush();}
    function button(text){
        return [...control('DeviceOverviewMount').children,...control('DeviceViewsMount').children]
            .find(c=>c.text.split(/ · |\n/)[0]===text);
    }
    return {device,execution,owner,control,events,run,button,diagnose(sources){diagnostics({sources});},
        press(text){const c=button(text);assert.ok(c?.enabled,text);events.get(c.id+'.onPressed')();},choose(id,value){const c=control(id);c.selected=value;events.get(id+'.onSelectionChanged')?.();}};
}

test('Jog opens with PLC settings, converts only step angles and preserves a populated control',async()=>{
    const jog={fLinearStep:12,fAngularStep:Math.PI/18,fJointStep:Math.PI/6,fLinearVelocity:25,fAngularVelocity:0.12,fJointVelocity:0.3};
    const h=harness(jog);await h.device.select('Alpha');h.device.bindWorkspace(h.owner);await h.run(0);
    h.control('DirectfJointVelocity').setValue(0.2);
    h.press('Jog');await h.run(0);
    for(const [name,expected] of Object.entries({...jog,fAngularStep:10,fJointStep:30,fJointVelocity:0.2})){
        assert.ok(Math.abs(h.control('Direct'+name).getValue()-expected)<1e-9,name);
    }
});

test('Jog waits for the PLC echo and cancels a pending initialization on device change',async()=>{
    const jog={fLinearStep:0,fAngularStep:0.2,fJointStep:0.2,fLinearVelocity:10,fAngularVelocity:0.1,fJointVelocity:0.1};
    const h=harness(jog);await h.device.select('Alpha');h.device.bindWorkspace(h.owner);await h.run(0);
    h.press('Jog');await h.run(0);
    assert.equal(h.control('DirectfLinearVelocity').value,undefined);
    jog.fLinearStep=10;await h.run(100);
    assert.equal(h.control('DirectfLinearStep').value,10);
    h.press('Übersicht');h.press('Jog');h.press('Charlie');await flush();
    h.control('DirectfLinearStep').setValue(0);await h.run(0);
    assert.equal(h.control('DirectfLinearStep').value,0);
});

test('overview and details use the same device command target without duplicate hosts',async()=>{
    const h=harness();await h.device.select('Alpha');h.device.bindWorkspace(h.owner);await h.run(0);
    for(const [id,page] of [[1,'overview'],[2,'details'],[1,'overview']]){
        h.press(id===1?'Übersicht':'Technische Details');await flush();
        assert.equal(h.owner.getElement()[0].getAttribute('data-device-page'),page);
        const mounted=h.control('DeviceMount').children;
        assert.equal(mounted.length,1);
        assert.equal(mounted[0].attrs['data-tchmi-target-user-control'],'device');
        assert.equal(mounted[0].attrs['data-tchmi-component_path'],'ADS.PLC1.GVL.Alpha');
        assert.equal(mounted[0].attrs['data-tchmi-component_c'],'%s%ADS.PLC1.GVL.Alpha.HMI_COMPONENT_C%/s%');
    }
});

test('overview mounts unit communication, technical details own motion management and safety',async()=>{
    const h=harness();
    h.device.register({key:'Robot',label:'Robot',type:'DEVICE',path:'ADS.PLC1.GVL.Robot',expectedId:30,
        features:[['UnitComm','UNITCOMMUNICATION',31],['Motion','MOTIONMANAGER',32],['Safety','ROBOTSAFETY',33]]
            .map(([label,type,expectedId])=>({label,type,expectedId,path:'ADS.PLC1.GVL.'+label}))});
    await h.device.select('Robot');h.device.bindWorkspace(h.owner);await h.run(0);
    const paths=()=>h.control('FeatureMount').children.map(c=>c.attrs['data-tchmi-component_path']);
    assert.deepEqual(paths(),['ADS.PLC1.GVL.UnitComm']);
    assert.equal(h.button('Motion'),undefined);
    assert.equal(h.button('Safety'),undefined);
    h.press('Technische Details');
    assert.deepEqual(paths(),['ADS.PLC1.GVL.Motion','ADS.PLC1.GVL.Safety']);
    h.press('UnitComm');
    assert.deepEqual(paths(),['ADS.PLC1.GVL.UnitComm']);
    assert.equal(h.control('DeviceMount').children.length,0);
    h.press('Alpha');await flush();
    assert.deepEqual(paths(),['ADS.PLC1.GVL.Comm']);
});

test('object buttons switch directly to tools and discard the previous feature selection',async()=>{
    const h=harness();await h.device.select('Alpha');h.device.bindWorkspace(h.owner);await h.run(0);
    h.press('Comm');
    assert.equal(h.control('FeatureMount').children[0].attrs['data-tchmi-component_path'],'ADS.PLC1.GVL.Comm');
    h.press('Emag');await flush();
    assert.equal(h.control('DeviceContextStatus').text,'Emag / Übersicht');
    assert.equal(h.button('Emag').getElement()[0].getAttribute('aria-pressed'),'true');
    assert.equal(h.button('Comm'),undefined);
    assert.equal(h.control('FeatureMount').children.length,0);
    h.press('Charlie');await flush();
    assert.equal(h.control('DeviceContextStatus').text,'Charlie / Übersicht');
});

test('diagnostics update the feature color independently and reject stale identities',async()=>{
    const h=harness();await h.device.select('Alpha');h.device.bindWorkspace(h.owner);await h.run(0);
    const comm=h.button('Comm'),attr=c=>c.getElement()[0].getAttribute('data-hmi-device-state');
    h.diagnose([{path:'ADS.PLC1.GVL.Alpha',expectedId:10,componentState:5},
        {path:'ADS.PLC1.GVL.Comm',expectedId:1,componentState:'FAULTED'}]);
    assert.equal(attr(h.button('Alpha')),'executing');
    assert.equal(attr(comm),'fault');
    assert.match(comm.text,/FAULTED/);
    h.diagnose([{path:'ADS.PLC1.GVL.Comm',expectedId:99,componentState:3}]);
    assert.equal(attr(comm),'idle');
    assert.match(comm.text,/UNKNOWN/);
    assert.equal(h.button('Comm'),comm);
});

test('Execution Unit filter changes rows immediately and survives periodic refresh',async()=>{
    const h=harness();
    for(const [key,unitId]of [['AlphaSkill',10],['CharlieSkill',20],['SharedSkill',0]])
        h.execution.register({key,label:key,type:'SKILL',path:'ADS.PLC1.GVL.'+key,expectedId:100+unitId,unitId,hasSequence:false});
    h.execution.bindWorkspace(h.owner);await h.run(0);
    assert.equal(h.control('ExecOverviewTable').data.length,3);
    h.choose('ExecUnitFilter',20);await flush();
    assert.deepEqual(Array.from(h.control('ExecOverviewTable').data,x=>x.name),['CharlieSkill']);
    const updates=h.control('ExecUnitFilter').updates;
    await h.run(2000);await h.run(2000);
    assert.equal(h.control('ExecUnitFilter').selected,20);
    assert.equal(h.control('ExecUnitFilter').updates,updates);
    assert.deepEqual(Array.from(h.control('ExecOverviewTable').data,x=>x.name),['CharlieSkill']);
    h.choose('ExecUnitFilter',0);await flush();
    assert.equal(h.control('ExecOverviewTable').data.length,3);
});

test('detaching removes navigation handlers and controls',async()=>{
    const h=harness();await h.device.select('Alpha');h.device.bindWorkspace(h.owner);await h.run(0);
    const buttons=[h.button('Alpha'),h.button('Comm')];
    h.events.get('Workspace.onDetached')({destroy(){}});
    for(const c of buttons)assert.ok(!h.events.has(c.id+'.onPressed'));
    assert.equal(h.control('DeviceOverviewMount').children.length,0);
    assert.equal(h.control('DeviceViewsMount').children.length,0);
});
