const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.join(__dirname,'../ROBHMI');
const flush=async()=>{for(let i=0;i<40;i++)await Promise.resolve();};

function harness(){
    const events=new Map(),timers=new Map(),controls=new Map();let timerId=0;
    const element={id:'Workspace',setAttribute(){},getAttribute(){return null;},closest(selector){return selector.includes('workspace')?this:null;}};
    function control(id){
        if(controls.has(id))return controls.get(id);
        const c={id,selected:null,data:[],updates:0,text:'',children:[],getId(){return id;},
            getElement(){return {0:element,find(selector){return {length:1,attr:()=>selector.match(/id\$="([^"]+)"/)[1]};}};},
            setText(value){this.text=value;},setSrcData(value){this.data=value;this.updates++;this.selected=null;},
            getSelectedId(){return this.selected;},setSelectedId(id){this.selected=id;events.get(this.id+'.onSelectionChanged')?.();},
            getSelectedRowValue(){return null;},setSelectedRowIndex(){},addChild(c){this.children.push(c);},removeChild(){},destroy(){}};
        controls.set(id,c);return c;
    }
    class Symbol{watch(){return ()=>{};}isDestroyed(){return false;}destroy(){}}
    Symbol.readEx2=(symbol,callback)=>{
        const match=symbol.match(/GVL\.(\w+)\.HMI_/),id={Alpha:10,Charlie:20,Gripper:11,Emag:21}[match?.[1]]||1;
        callback({error:0,value:{stStatus:{stIdentity:{nComponentId:id}}}});
    };
    const TcHmi={Errors:{NONE:0},Symbol,Controls:{get:control},EventProvider:{register(name,fn){events.set(name,fn);return ()=>events.delete(name);}},
        ControlFactory:{createEx:(type,id)=>control(id)}};
    const window={RobitfDeviceCatalog:{DEVICE:{group:'Devices',parameters:[],url:'device'}},
        RobitfExecutionCatalog:{SKILL:{url:'skill'}},RobitfRequestManager:{executionId:BigInt}};
    const context={window,TcHmi,document:{documentElement:{contains:()=>true}},console,
        setTimeout(fn,ms){timers.set(++timerId,{fn,ms});return timerId;},clearTimeout(id){timers.delete(id);}};
    for(const name of ['DeviceManager','ExecutionManager'])vm.runInNewContext(fs.readFileSync(path.join(root,'Scripts/'+name+'.js'),'utf8'),context);
    const device=window.RobitfDeviceManager,execution=window.RobitfExecutionManager,owner=control('Workspace');
    for(const [key,id,unitId,category]of [['Alpha',10,10,'UNIT'],['Charlie',20,20,'UNIT'],['Gripper',11,10,'TOOL'],['Emag',21,20,'TOOL']])
        device.register({key,label:key,type:'DEVICE',path:'ADS.PLC1.GVL.'+key,expectedId:id,unitId,category});
    async function run(ms){for(const [id,timer]of [...timers])if(timer.ms===ms){timers.delete(id);timer.fn();}await flush();}
    return {device,execution,owner,control,events,run,choose(id,value){const c=control(id);c.selected=value;events.get(id+'.onSelectionChanged')?.();}};
}

test('Unit selection changes content and limits tools to that Unit',async()=>{
    const h=harness();await h.device.select('Alpha');h.device.bindWorkspace(h.owner);await h.run(0);
    assert.equal(h.control('DeviceContextStatus').text,'Alpha / Übersicht');
    h.choose('UnitPicker',20);await flush();
    assert.equal(h.control('UnitPicker').selected,20);
    assert.equal(h.control('DevicePicker').selected,20);
    assert.deepEqual(Array.from(h.control('DevicePicker').data,x=>x.text),['Charlie (Unit)','Emag']);
    assert.equal(h.control('DeviceContextStatus').text,'Charlie / Übersicht');
    h.choose('DevicePicker',21);await flush();
    assert.equal(h.control('UnitPicker').selected,20);
    assert.equal(h.control('DeviceContextStatus').text,'Emag / Übersicht');
    h.choose('ViewPicker',2);await flush();
    assert.equal(h.control('DeviceContextStatus').text,'Emag / Technische Details');
});

test('registry notifications retain selection without rebuilding unchanged pickers',async()=>{
    const h=harness();await h.device.select('Charlie');h.device.bindWorkspace(h.owner);await h.run(0);
    h.choose('DevicePicker',21);await flush();
    const count=h.control('DevicePicker').updates;
    h.device.register({key:'OtherTool',label:'Other tool',type:'DEVICE',path:'ADS.PLC1.GVL.Other',expectedId:12,unitId:10,category:'TOOL'});
    assert.equal(h.control('DevicePicker').updates,count);
    assert.equal(h.control('DevicePicker').selected,21);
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

test('detaching workspaces removes combobox event handlers',async()=>{
    const h=harness();h.device.bindWorkspace(h.owner);await h.run(0);
    h.events.get('Workspace.onDetached')({destroy(){}});
    assert.ok(!h.events.has('UnitPicker.onSelectionChanged'));
    assert.ok(!h.events.has('DevicePicker.onSelectionChanged'));
    assert.ok(!h.events.has('ViewPicker.onSelectionChanged'));
});
