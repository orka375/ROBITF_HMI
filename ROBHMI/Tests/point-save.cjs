'use strict';
// Isolated protocol tests. No real ADS server or PLC is contacted.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.resolve(__dirname,'..'),copy=x=>JSON.parse(JSON.stringify(x));
async function scenario(mode,flag='bSave'){
    const writes=[],errors=[];let attached=true;
    const fields=['bSelect','bCreate','bEdit','bUpdateEdit','bCancelEdit','bSave','bDelete','bLoadFile','bSaveFile','bCaptureJoints'];
    const draft={nEditedPointId:7,stJoints:{joint1:0,joint2:0,joint3:0,joint4:0,joint5:0,joint6:0},bJointsValid:false,eJointMode:0,sName:'CHANGED',stPose:{x:1,y:2,z:3,roll:.1,pitch:.2,yaw:.3},eFrame:0};
    const component={bControlEnabled:true,stStatus:{stIdentity:{nComponentId:103}}};
    const base={nRequestId:10,bStart:false,bStop:false,bReset:false,bRecover:false,bAcknowledge:false};
    const point={bFileBusy:false,bPersistenceBlocked:false,bDatabaseReady:true,nPointCount:0,aPointList:[{id:0,name:''}],bEditActive:flag!=='bCreate'||mode==='activeEdit',bLastAccepted:true,nSelectedPointId:7,nLastControlRequestId:10,
        stEditedPoint:{id:7,name:'OLD',x:0,y:0,z:0,rx:0,ry:0,rz:0,ref_frame:0}};
    if(mode==='duplicate')point.aPointList=[{id:1,name:draft.sName}];
    if(mode==='full')point.aPointList=Array.from({length:10},(_,i)=>({id:i+1,name:'P'+i}));
    if(mode==='notReady')point.bDatabaseReady=false;
    let mailbox={nRequestId:10,...Object.fromEntries(fields.map(k=>[k,false])),sName:'OLD',stPose:copy(draft.stPose),eFrame:0};
    const owner={getElement(){const e=[{}];e.closest=()=>({find:()=>({filter:()=>({length:0})})});return e;}};
    const window={RobitfDeviceManager:{guardOwner:()=>attached,guardDraft:()=>attached}};
    const TcHmi={Errors:{NONE:0},Controls:{get(){}},Symbol:{
        readEx2(symbol,fn){const value=symbol.includes('HMI_COMPONENT_S')?component:symbol.includes('HMI_COMPONENT_C')?base:symbol.includes('HMI_FEATURE_S')?{bAvailable:true}:symbol.includes('HMI_POINTMANAGER_S')?point:mailbox;fn({error:0,value:copy(value)});},
        writeEx(symbol,value,fn){
            writes.push(copy(value));mailbox=copy(value);
            if(value.bUpdateEdit||value.bCreate){
                if(value.bCreate)point.bEditActive=true;
                point.nLastControlRequestId=mode==='timeout'?10:value.nRequestId;point.bLastAccepted=mode!=='rejected';
                const p=value.stPose;point.stEditedPoint={id:mode==='targetChanged'?8:7,name:value.sName,x:mode==='mismatch'?99:p.x,y:p.y,z:p.z,rx:p.roll,ry:p.pitch,rz:p.yaw,ref_frame:0,stJoints:copy(value.stJoints),bJointsValid:value.bJointsValid,eJointMode:value.eJointMode};
                if(mode==='inactive')point.bEditActive=false;
                if(mode==='permissionLost')component.bControlEnabled=false;
                if(mode==='contextChanged')attached=false;
                if(mode==='valuesChanged')draft.sName='NEWER';
            }
            if(value.bSave){point.nLastControlRequestId=value.nRequestId;point.bEditActive=false;point.stSelectedPoint=copy(point.stEditedPoint);}
            fields.forEach(k=>mailbox[k]=false);fn({error:mode==='writeFailure'?1:0});
        }
    }};
    const sandbox={window,TcHmi,document:{documentElement:{contains:()=>true}},setTimeout:fn=>{fn();return 1;},console:{error:(...x)=>errors.push(x.map(String).join(' ')),info(){}}};
    vm.createContext(sandbox);vm.runInContext(fs.readFileSync(path.join(root,'Scripts/RequestManager.js'),'utf8'),sandbox);
    await window.RobitfRequestManager.feature(owner,()=> 'ADS.PLC1.MAIN.UR_ALPHA.PM',()=>component,'POINTMANAGER',flag,()=>({componentId:103,settings:copy(draft)}));
    return {writes,errors};
}
(async()=>{
    let result=await scenario('ok');assert.equal(result.writes.length,2);assert.equal(result.writes[0].bUpdateEdit,true);assert.equal(result.writes[1].bSave,true);assert(result.writes[1].nRequestId>result.writes[0].nRequestId);assert.equal(result.errors.length,0);
    for(const mode of ['rejected','mismatch','targetChanged','inactive','permissionLost','contextChanged','valuesChanged','timeout','writeFailure']){
        result=await scenario(mode);assert.equal(result.writes.length,1,mode);assert.equal(result.writes[0].bSave,false,mode);assert(result.errors.length,mode);
    }
    result=await scenario('ok','bCreate');assert.equal(result.writes.length,1);assert.equal(result.writes[0].bCreate,true);assert.equal(result.errors.length,0);
    for(const mode of ['duplicate','full','notReady','activeEdit']){
        result=await scenario(mode,'bCreate');assert.equal(result.writes.length,0,mode);assert(result.errors.length,mode);
    }
    for(const mode of ['rejected','mismatch','inactive','timeout','writeFailure']){
        result=await scenario(mode,'bCreate');assert.equal(result.writes.length,1,mode);assert(result.errors.length,mode);
    }
    // Point fields become valid for saving automatically, without a prepare call.
    const window={RobitfDeviceManager:{isCurrent:()=>true}};
    vm.runInNewContext(fs.readFileSync(path.join(root,'Scripts/DraftManager.js'),'utf8'),{window,console});
    const c={path:'ADS.PLC1.MAIN.UR_ALPHA.PM',componentId:103,generation:1,kind:'POINTMANAGER'},api=window.RobitfDraftManager;
    api.begin(c);let value;api.subscribe(c,v=>value=v);assert.equal(value.published,null);
    api.edit(c,'sName','POINT');assert.equal(value.published.sName,'POINT');assert.equal(api.authorized(c,value.published),true);
    api.edit(c,'stPose.x',123);assert.equal(value.published.stPose.x,123);
    api.edit(c,'sName','');assert.equal(value.published,null);
    api.edit(c,'sName','POINT');api.edit(c,'eFrame',2);assert.equal(value.published,null,'TRF is not a supported stored point frame');
    await testTouchUp();
    console.log('PASS: point create/save acknowledgements, duplicate/full/busy database checks, guarded save, native edit events and read-only stationary BRF TouchUpFromRobot; no manual prepare.');
})().catch(e=>{console.error(e);process.exitCode=1;});

async function testTouchUp(){
    for(const mode of ['ok','moving','invalid','identity','pending','frame','switched','edited']){
        let current=true,value,writes=0;
        const robot=Object.freeze({path:'ADS.PLC1.MAIN.UR_ALPHA',componentId:100,generation:1});
        const c={path:robot.path+'.PM',componentId:103,generation:1,kind:'POINTMANAGER'};
        const pose={x:123.123456789,y:2,z:3,roll:.1,pitch:.2,yaw:.3};
        const window={RobitfDeviceManager:{isCurrent:()=>current,pointRobotSource:()=>current?robot:null}};
        const node={hasAttribute:()=>false,parentElement:null},owner={getElement:()=>[node]};
        const TcHmi={Errors:{NONE:0},Symbol:{readEx2(symbol,fn){
            if(mode==='switched')current=false;
            if(mode==='edited')window.RobitfDraftManager.edit(c,'sName','NEW');
            fn({error:0,value:symbol.includes('COMPONENT_S')?{stStatus:{stIdentity:{nComponentId:mode==='identity'?999:100}}}:
                {bHmiMotionPending:mode==='pending',stMotionStatus:{bFeedbackValid:mode!=='invalid',bMotionStopped:mode!=='moving',bMoving:mode==='moving',stTCPPosition:pose}}});
        },writeEx(){writes++;throw Error('TouchUp must never write to PLC');}}};
        vm.runInNewContext(fs.readFileSync(path.join(root,'Scripts/DraftManager.js'),'utf8'),{window,TcHmi,document:{documentElement:{contains:()=>true}},setTimeout,clearTimeout,console});
        const api=window.RobitfDraftManager;
        api.begin(c);api.subscribe(c,s=>value=s);api.edit(c,'sName','PICK');
        if(mode==='frame')api.edit(c,'eFrame',1);
        await api.touchUpFromRobot(owner,()=>c);
        assert.equal(writes,0,mode);
        assert.equal(value.working.stPose.x,mode==='ok'?pose.x:0,mode);
        if(mode==='ok'){assert.equal(value.published.sName,'PICK');assert.match(value.message,/copied in BRF/);}
    }
    const editor=fs.readFileSync(path.join(root,'UserControl/Parameters/UC_PointEditor.usercontrol'),'utf8');
    assert(!editor.includes('onUserInteractionFinished'),'point inputs must use their native change events');
    assert(editor.includes('.onTextChanged'));assert(editor.includes('.onValueChanged'));
}
