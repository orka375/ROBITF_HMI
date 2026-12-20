/* Run with Node. All PLC access and controls are mocked; no machine connection. */
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const copy=v=>JSON.parse(JSON.stringify(v));
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const pose=()=>({x:0,y:0,z:0,roll:0,pitch:0,yaw:0});
// Discovery can register executions before parameter schemas load.
{
    const window={};
    const sandbox=vm.createContext({window,console});
    for(const file of ['ExecutionCatalog.js','ExecutionManager.js','ExecutionRegistry.js'])
        vm.runInContext(fs.readFileSync(path.join(root,'Scripts',file),'utf8'),sandbox);
    assert.equal(window.RobitfSkillParameterSchemas,undefined);
    assert.equal(window.RobitfExecutionManager.diagnosticTargets().length,0,'Instance registries are now supplied by PLC discovery');
    window.RobitfExecutionManager.replaceRegistry([{key:'PLC1:124',label:'PickAt',type:'SKILL',skillType:'PICK_AT',path:'ADS.PLC1.MAIN.PICK',
        expectedId:124,parameters:{schema:'PICK_AT',path:'ADS.PLC1.GVL_SETTINGS.PICK_PARAM',editable:true}}]);
    assert.equal(window.RobitfExecutionManager.diagnosticTargets()[0].path,'ADS.PLC1.MAIN.PICK');
    vm.runInContext(fs.readFileSync(path.join(root,'Scripts','SkillParameterSchemas.js'),'utf8'),sandbox);
    assert.equal(window.RobitfSkillParameterSchemas.PICK_AT.fields.length,23);
    assert.throws(()=>window.RobitfExecutionManager.register({key:'BAD',label:'Bad',type:'SKILL',path:'ADS.PLC1.MAIN.BAD',expectedId:301,parameters:{schema:'',path:'ADS.PLC1.GVL_SETTINGS.BAD'}}),/schema key/);
}
// Compare every schema leaf with current PLC declarations and engineering registration.
{
    const window={},sandbox=vm.createContext({window});
    for(const file of ['SkillParameterSchemas.js','ExecutionCatalog.js','ExecutionManager.js'])
        vm.runInContext(fs.readFileSync(path.join(root,'Scripts',file),'utf8'),sandbox);
    const library=path.resolve(root,'../../ROBITF_Library/TwinCAT Project1');
    const readPlc=rel=>fs.readFileSync(path.join(library,rel),'utf8');
    function declarations(source){
        const clean=source.replace(/\/\/[^\n]*/g,'');
        const result={};
        for(const match of clean.matchAll(/([A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)*)\s*:\s*([A-Za-z_]\w*)(?:\((\d+)\))?/g))
            for(const name of match[1].split(/\s*,\s*/))result[name]={type:match[2],length:Number(match[3])};
        return result;
    }
    const types={
        ST_ManipulationParameters:declarations(readPlc('COMMON/DUTs/Execution/ST_ManipulationParameters.TcDUT')),
        ST_Target:declarations(readPlc('COMMON/DUTs/Geometry/ST_Target.TcDUT')),
        ST_Pose:declarations(readPlc('COMMON/DUTs/Geometry/ST_Pose.TcDUT'))
    };
    const config=JSON.parse(fs.readFileSync(path.join(root,'Properties/tchmiconfig.json'),'utf8'));
    const project=fs.readFileSync(path.join(root,'ROBHMI.hmiproj'),'utf8');
    let id=400;
    for(const [key,schema] of Object.entries(window.RobitfSkillParameterSchemas)){
        const name=schema.label.replace(' parameters',''),source=readPlc('EXECUTION/POUs/Skills/FB_E4_'+name+'.TcPOU');
        const members=declarations(/VAR_INPUT([\s\S]*?)END_VAR/.exec(source)[1]);
        for(const field of schema.fields){
            let fields=schema.storage==='members'?members:types.ST_ManipulationParameters,leaf;
            for(const part of field.path.split('.')){leaf=fields?.[part];assert.ok(leaf,key+': unknown PLC field '+field.path);fields=types[leaf.type];}
            const expected={BOOL:'boolean',STRING:'string',LREAL:'number',INT:'number',UDINT:'number',TIME:'time',E_Directions:'enum',E_RefFrame:'enum'}[leaf.type];
            assert.equal(field.kind,expected,key+': '+field.path);
            if(field.kind==='string')assert.equal(field.maxLength,leaf.length);
            if(['INT','UDINT'].includes(leaf.type))assert.equal(field.integer,true);
        }
        const url=window.RobitfExecutionCatalog[key].url;
        assert.ok(config.userControls.some(c=>c.url===url),key+' config');
        assert.ok(project.includes(url.replaceAll('/','\\')),key+' project');
        assert.ok(fs.existsSync(path.join(root,url+'.json')));
        window.RobitfExecutionManager.register({key,label:name,type:'SKILL',skillType:key,path:'ADS.PLC1.MAIN.'+key,expectedId:id++,parameters:{schema:key,path:'ADS.PLC1.GVL_SETTINGS.'+key,editable:true}});
    }
    assert.throws(()=>window.RobitfExecutionManager.register({key:'MISMATCH',label:'Mismatch',type:'SKILL',skillType:'LANDMARK',path:'ADS.PLC1.MAIN.BAD',expectedId:999,parameters:{schema:'PICK_AT',path:'ADS.PLC1.MAIN.BAD'}}),/must match/);
}
function fixture(){
    return {sTargetPoint:'PICK',bUseExplicitTarget:false,stTarget:{ref_frame:0,pose:pose()},stOffset:{...pose(),x:1/3},
        eApproachDirection:0,fApproachDistance:50,fFastVelocity:25,fSlowVelocity:10,fAcceleration:100,
        fApproachJointVelocity:.1,fApproachJointAcceleration:.2,tStepTimeout:30000,
        sSecondPoint:'UNTOUCHED',stSecondTarget:{ref_frame:2,pose:pose()},nScene:7,bReturnHome:false};
}
function harness(mode='ok',schemaKey='PICK_AT'){
    const controls=new Map(),events=new Map(),writes=[],inputs=[];
    const direct=schemaKey==='CHANGE_TOOL'||schemaKey==='LANDMARK';
    const sample=direct?{
        sSafePoint:'SAFE',sApproachPoint:'APPROACH',sChangePoint:'CHANGE',nTargetToolId:42,
        fRobotVelocity:1,fRobotAcceleration:2,tStepTimeout:30000,
        sPhotoPoint:'PHOTO',nScene:2,fJointVelocity:1,fJointAcceleration:2,stFlangeCamera:pose(),stQRToCRF:pose(),
        fCameraDistanceMm:400,fMinPlaneDistanceMm:80,fMaxPlaneDistanceMm:1000,fMaxOpticalTiltDeg:5,
        tSettleTime:300,sExpectedCode:'QR',bApproachAfterMeasurement:false,fTargetHeightMm:0,fLinearVelocity:0,fLinearAcceleration:0
    }:{...fixture(),bUseExplicitSecond:false,stSecondOffset:pose(),eSecondApproachDirection:0,fSecondApproachDistance:50,
        bUseMiddle:false,sMiddlePoint:'',bRequirePressFeedback:true,sHomePoint:'HOME',
        nSensorToolId:42,eSearchDirection:0,fSearchDistance:50,fSensorOffset:0,fRetractVelocity:4,sSavePointName:'FOUND'};
    let live=sample,context={key:'PICK',path:'ADS.PLC1.MAIN.PICK',componentId:300,generation:1,parameterPath:direct?'ADS.PLC1.MAIN.PICK':'ADS.PLC1.GVL_SETTINGS.PICK_PARAM',schema:schemaKey},allowed=true;
    const logs=[];
    class Control{
        constructor(id,type='',attrs={}){this.id=id;this.type=type;this.attrs=attrs;this.children=[];this.value=0;this.text='';this.selectedId=0;this.enabled=false;this.node={style:{},setAttribute:(k,v)=>this.attrs[k]=v};controls.set(id,this);}
        getId(){return this.id;}
        addChild(c){this.children.push(c);}
        getElement(){const a=[this.node];a.find=selector=>{const suffix=/\[id\$="([^"]+)"\]/.exec(selector)?.[1];const c=[...controls.values()].find(c=>c.id.endsWith(suffix));return {length:c?1:0,attr:()=>c?.id};};return a;}
        setText(v){this.text=v;this.emit('.onTextChanged');}getText(){return this.text;}
        setValue(v){this.value=v;this.emit('.onValueChanged');}
        getValue(){return this.type.endsWith('NumericInput')?Math.trunc(this.value*1e4)/1e4:this.value;}
        setSelectedId(v){this.selectedId=v;this.emit('.onSelectionChanged');}getSelectedId(){return this.selectedId;}
        setIsEnabled(v){this.enabled=v;}
        emit(event){for(const fn of events.get(this.id+event)||[])fn();}
    }
    const owner=new Control('Parameters');
    for(const name of ['SkillParameterFields','SkillParameterTitle','SkillParameterMessage','SkillParameterSave','SkillParameterReload'])new Control('Parameters.'+name);
    const window={confirm:()=>true,HmiResponsiveLayout:{refresh(){}},RobitfExecutionManager:{parameterContext:()=>context,
        canEditParameters:()=>allowed}};
    const TcHmi={Errors:{NONE:0},Controls:{get:id=>controls.get(id)},ControlFactory:{createEx(type,id,attrs){const c=new Control(id,type,attrs);if(/NumericInput|Textbox|Combobox$/.test(type))inputs.push(c);return c;}},
        EventProvider:{register(name,fn){const f=events.get(name)||[];f.push(fn);events.set(name,f);return ()=>events.set(name,(events.get(name)||[]).filter(x=>x!==fn));}},
        Symbol:{readEx2(symbol,fn){
            let data;
            if(symbol.includes('PICK_PARAM'))data=live;
            else if(direct&&!symbol.includes('HMI_'))data=live[symbol.slice(0,-4).split('.').pop()];
            else if(symbol.includes('HMI_COMPONENT_S'))data={bControlEnabled:mode!=='permissionLost',stStatus:{stIdentity:{nComponentId:mode==='wrongIdentity'?999:300}}};
            else if(symbol.includes('HMI_EXECUTABLE_V2_S'))data={stExecution:{bValid:true,eState:mode==='running'?20:0}};
            else if(symbol.includes('HMI_EXECUTABLE_V2_C'))data={bExecute:mode==='pendingExecute',bPause:false,bResume:false,bAbort:false};
            if(mode==='switch'&&symbol.includes('HMI_EXECUTABLE_V2_C'))context={...context,generation:2};
            fn({error:0,value:copy(data)});
        },writeEx(symbol,value,fn){writes.push({symbol,value:copy(value)});if(mode!=='readbackMismatch'&&mode!=='writeFailure'&&!(mode==='secondWriteFailure'&&writes.length===2)){if(direct)live[symbol.slice(0,-4).split('.').pop()]=copy(value);else live=copy(value);}fn({error:mode==='writeFailure'||mode==='secondWriteFailure'&&writes.length===2?1:0});}}};
    const sandbox={window,TcHmi,console:{error:e=>logs.push(String(e)),info(){}},setTimeout,clearTimeout,setInterval:()=>1,clearInterval(){}};
    vm.createContext(sandbox);
    for(const file of ['SkillParameterSchemas.js','SkillParameterManager.js'])vm.runInContext(fs.readFileSync(path.join(root,'Scripts',file),'utf8'),sandbox);
    const api=window.RobitfSkillParameterManager,schema=window.RobitfSkillParameterSchemas[schemaKey];
    const field=name=>inputs[schema.fields.findIndex(f=>f.path===name)];
    return {api,schema,owner,controls,writes,inputs,field,logs,events,
        changeLive(fn){live=fn(copy(live));},deny(){allowed=false;},
        message:()=>controls.get('Parameters.SkillParameterMessage').text,
        saveEnabled:()=>controls.get('Parameters.SkillParameterSave').enabled};
}
async function setup(mode,schemaKey){const h=harness(mode,schemaKey);h.api.bind(h.owner);await new Promise(resolve=>setTimeout(resolve,10));for(let i=0;i<5;i++)await tick();return h;}
(async()=>{
    let h=await setup();
    assert.equal(h.inputs.length,h.schema.fields.length);
    assert.equal(h.inputs.length,23);
    assert.equal(h.writes.length,0,'loading must never write');
    assert.equal(h.saveEnabled(),false);
    assert.equal(h.field('sTargetPoint').getText(),'PICK');
    assert.equal(h.field('tStepTimeout').getValue(),30);
    assert.equal(h.field('stTarget.pose.x').node.style.display,undefined); // visibility belongs to its pair
    h.field('fSlowVelocity').setValue(9);
    assert.equal(h.saveEnabled(),true);
    assert.equal(h.writes.length,0,'typing must never write');
    await h.api.save(h.owner);
    assert.equal(h.writes.length,1);
    assert.equal(h.writes[0].symbol,'%s%ADS.PLC1.GVL_SETTINGS.PICK_PARAM%/s%');
    assert.equal(h.writes[0].value.fSlowVelocity,9);
    assert.equal(h.writes[0].value.stOffset.x,1/3,'untouched LREAL precision must survive display rounding');
    assert.equal(h.writes[0].value.sSecondPoint,'UNTOUCHED');
    assert.equal(h.writes[0].value.nScene,7);
    assert.equal(h.saveEnabled(),false);
    assert.match(h.message(),/saved in the running PLC/);
    await h.api.save(h.owner);assert.equal(h.writes.length,1,'unchanged save is a no-op');

    h=await setup();h.field('fSlowVelocity').setValue(26);await h.api.save(h.owner);
    assert.equal(h.writes.length,0);assert.match(h.message(),/must not exceed/);
    h=await setup();h.field('sTargetPoint').setText('');await h.api.save(h.owner);
    assert.equal(h.writes.length,0);assert.match(h.message(),/point name/);
    h=await setup();h.field('fSlowVelocity').setValue(9);h.changeLive(v=>({...v,fAcceleration:200}));await h.api.save(h.owner);
    assert.equal(h.writes.length,0);assert.match(h.message(),/changed externally/);
    for(const mode of ['permissionLost','wrongIdentity','running','pendingExecute','switch']){
        h=await setup(mode);h.field('fSlowVelocity').setValue(9);await h.api.save(h.owner);assert.equal(h.writes.length,0,mode);
    }
    h=await setup();h.field('fSlowVelocity').setValue(9);h.deny();await h.api.save(h.owner);assert.equal(h.writes.length,0);
    for(const mode of ['writeFailure','readbackMismatch']){
        h=await setup(mode);h.field('fSlowVelocity').setValue(9);await h.api.save(h.owner);
        assert.equal(h.writes.length,1);assert.equal(h.saveEnabled(),false);await h.api.save(h.owner);assert.equal(h.writes.length,1,'no automatic retry');
    }
    h=await setup();
    const time=h.schema.fields.find(f=>f.path==='tStepTimeout'),direction=h.schema.fields.find(f=>f.path==='eApproachDirection');
    assert.equal(h.api.decode(time,'PT30S'),30);assert.equal(h.api.decode(time,'P1DT2H3M4.5S'),93784.5);
    assert.equal(h.api.encode(time,1.125,'PT30S'),'PT1.125S');assert.equal(h.api.encode(time,1.125,30000),1125);
    assert.equal(h.api.decode(direction,'COMMON.E_Directions.Xplus'),2);assert.equal(h.api.encode(direction,4,'COMMON.E_Directions.Zplus'),'COMMON.E_Directions.Yplus');
    assert.equal(h.api.idle({stExecution:{bValid:true,eState:'COMMON.E_ExecutionState.EXECUTING'}}),false);
    assert.equal(h.api.idle({stExecution:{bValid:false}}),true);
    assert.equal(h.api.idle({}),false);
    // Every concrete skill mounts its real fields and can save without starting execution.
    for(const key of ['DROP_AT','PLACE_AT','PICK_PLACE','PRESS_BUTTON','DETECT_COLOR','FIND_OBJECT_Z','UNSTACK','CHANGE_TOOL','LANDMARK']){
        h=await setup('ok',key);assert.equal(h.inputs.length,h.schema.fields.length,key);
        assert.equal(h.writes.length,0,key);
        h.field('tStepTimeout').setValue(31);await h.api.save(h.owner);
        assert.equal(h.writes.length,1,key+': '+h.message());
        assert.match(h.message(),/saved in the running PLC/,key);
        if(h.schema.storage==='members')assert.equal(h.writes[0].symbol,'%s%ADS.PLC1.MAIN.PICK.tStepTimeout%/s%');
    }
    h=await setup('ok','CHANGE_TOOL');h.field('nTargetToolId').setValue(1.5);await h.api.save(h.owner);
    assert.equal(h.writes.length,0);assert.match(h.message(),/integer/);
    h=await setup('ok','PICK_PLACE');h.field('sSecondPoint').setText('');await h.api.save(h.owner);
    assert.equal(h.writes.length,0);assert.match(h.message(),/second point/);
    h=await setup('ok','UNSTACK');h.field('eSearchDirection').setSelectedId(1);await h.api.save(h.owner);
    assert.equal(h.writes.length,0);assert.match(h.message(),/Zplus/);
    h=await setup('ok','LANDMARK');h.field('fMinPlaneDistanceMm').setValue(1001);await h.api.save(h.owner);
    assert.equal(h.writes.length,0);assert.match(h.message(),/Maximum plane/);
    h=await setup('ok','LANDMARK');h.field('bApproachAfterMeasurement').setSelectedId(1);await h.api.save(h.owner);
    assert.equal(h.writes.length,0);assert.match(h.message(),/range/);
    h=await setup('ok','LANDMARK');h.field('stFlangeCamera.x').setValue(12);await h.api.save(h.owner);
    assert.equal(h.writes.length,1);assert.equal(h.writes[0].symbol,'%s%ADS.PLC1.MAIN.PICK.stFlangeCamera%/s%');
    assert.deepEqual(h.writes[0].value,{...pose(),x:12});
    h=await setup('secondWriteFailure','CHANGE_TOOL');h.field('sSafePoint').setText('NEW_SAFE');h.field('sChangePoint').setText('NEW_CHANGE');
    await h.api.save(h.owner);assert.equal(h.writes.length,2);assert.equal(h.saveEnabled(),false);
    assert.match(h.message(),/some parameters may already be saved/);await h.api.save(h.owner);assert.equal(h.writes.length,2);
    h=await setup('ok','CHANGE_TOOL');h.field('sSafePoint').setText('NEW');h.changeLive(v=>({...v,sChangePoint:'EXTERNAL'}));await h.api.save(h.owner);
    assert.equal(h.writes.length,0);assert.match(h.message(),/changed externally/);
    console.log('PASS: all ten skill forms, integer/conditional/search validation, individual member and pose writes, partial failure stop and conflict protection.');
    console.log('PASS: 23 typed native fields; no writes on load/edit; explicit save/readback; precision and unknown fields preserved; validation, conflicts, identity, active execution, context changes and failure retry guards.');
})().catch(e=>{console.error(e);process.exitCode=1;});
