const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const clone = value => JSON.parse(JSON.stringify(value));
const flags = ['bStart','bStop','bReset','bPause','bContinue','bApplyMode','bApplySpeed','bSelectProcess'];
const source = fs.readFileSync(path.join(__dirname,'../ROBHMI/Scripts/CellSpeedManager.js'),'utf8');
const flush = async () => { for (let i=0;i<12;i++) await Promise.resolve(); };

async function harness(t) {
    const element = {addEventListener(){},removeEventListener(){}};
    const owner = {value:0,enabled:false,getElement:()=>[element],getValue(){return this.value;},
        setValue(v){this.value=v;},setIsEnabled(v){this.enabled=v;}};
    const component = {bControlEnabled:true,stStatus:{bSetupValid:true,stIdentity:{nComponentId:600}}};
    const cell = {lrSpeedOverride:80,nLastHmiRequestId:4000000000,nLastHmiAttemptId:4000000001,bLastHmiAccepted:true};
    const mailbox = {nRequestId:4000000002,eModeRequest:2,nProcessSelection:1,lrSpeedOverride:80,
        ...Object.fromEntries(flags.map(k=>[k,false]))};
    const state = {writes:[],feedback:'',reject:'',ack:true,offline:false,clock:1800000000000,step:0,mailboxHook:null};
    let listener;
    const snapshot = {ready:true,header:{sSession:'one',nRevision:1},components:[{sCategory:'CELL',sType:'CELL',nComponentId:600}]};
    const window = {addEventListener(){},removeEventListener(){},RobitfRegistryClient:{
        subscribe(fn){listener=fn;fn(snapshot);return ()=>{};},
        diagnosticTargets:()=>[{path:'ADS.PLC1.GVL_Cell.CELL',expectedId:600}]
    }};
    class Clock extends Date { static now(){state.clock+=state.step;return state.clock;} }
    const TcHmi = {Errors:{NONE:0},Controls:{get:()=>({setText:s=>{state.feedback=s;}})},Symbol:{
        readEx2(symbol,cb){
            if (state.offline) {cb({error:1});return;}
            if (symbol.includes('HMI_CELL_C') && state.mailboxHook) state.mailboxHook();
            const value=symbol.includes('HMI_COMPONENT_S')?component:symbol.includes('HMI_CELL_S')?cell:mailbox;
            cb({error:0,value:clone(value)});
        },
        writeEx(symbol,value,cb){
            state.writes.push({symbol,value:clone(value)});
            if(state.ack){
                cell.nLastHmiAttemptId=value.nRequestId;
                cell.nLastHmiRequestId=value.nRequestId;
                cell.bLastHmiAccepted=!state.reject;
                cell.stLastHmiError={sMessage:state.reject};
                if(!state.reject)cell.lrSpeedOverride=value.lrSpeedOverride;
                Object.assign(mailbox,value);
                for(const flag of flags)mailbox[flag]=false;
            }
            cb({error:0});
        }
    }};
    vm.runInNewContext(source,{window,TcHmi,Date:Clock,Number,Promise,setTimeout,clearTimeout,console});
    const manager=window.RobitfCellSpeedManager;
    manager.attach(owner);t.after(()=>manager.detach(owner));await flush();
    return {owner,component,cell,mailbox,state,manager,notify:listener,snapshot};
}

test('initial state displays actual Cell speed and sends no writes',async t=>{
    const h=await harness(t);
    assert.equal(h.owner.value,80);assert.equal(h.owner.enabled,true);assert.equal(h.state.writes.length,0);
});
test('one whole mailbox request applies speed and waits for correlated acknowledgement',async t=>{
    const h=await harness(t);h.owner.value=25;
    await h.manager.submit(h.owner);
    assert.equal(h.state.writes.length,1);
    const {symbol,value}=h.state.writes[0];
    assert.equal(symbol,'%s%ADS.PLC1.GVL_Cell.CELL.HMI_CELL_C%/s%');
    assert.equal(value.lrSpeedOverride,25);assert.ok(value.nRequestId>4000000002);
    assert.equal(value.eModeRequest,2);assert.equal(value.nProcessSelection,1);
    for(const flag of flags)assert.equal(value[flag],flag==='bApplySpeed');
    assert.equal(h.owner.value,25);assert.equal(h.owner.enabled,true);assert.match(h.state.feedback,/Speed applied/);
});
test('0 percent is valid and subsequent requests use strictly increasing IDs',async t=>{
    const h=await harness(t);h.owner.value=0;await h.manager.submit(h.owner);
    h.owner.value=100;await h.manager.submit(h.owner);
    assert.equal(h.state.writes[0].value.lrSpeedOverride,0);
    assert.ok(h.state.writes[1].value.nRequestId>h.state.writes[0].value.nRequestId);
});
test('PLC rejection restores actual speed and displays the rejection without replaying',async t=>{
    const h=await harness(t);h.state.reject='Cell control not authorized';h.owner.value=40;
    await h.manager.submit(h.owner);
    assert.equal(h.owner.value,80);assert.match(h.state.feedback,/not authorized/);assert.equal(h.state.writes.length,1);
});
test('fresh permission checks and an occupied mailbox prevent submission',async t=>{
    const h=await harness(t);h.component.bControlEnabled=false;h.owner.value=20;await h.manager.submit(h.owner);
    assert.equal(h.state.writes.length,0);assert.equal(h.owner.enabled,false);
    h.component.bControlEnabled=true;
    // Reattach to receive a fresh permitted snapshot.
    h.manager.detach(h.owner);h.manager.attach(h.owner);await flush();
    h.mailbox.bStop=true;h.owner.value=20;await h.manager.submit(h.owner);
    assert.equal(h.state.writes.length,0);assert.equal(h.mailbox.bStop,true);assert.match(h.state.feedback,/mailbox is busy/);
});
test('invalid values, exhausted request IDs and identity mismatches never write',async t=>{
    const h=await harness(t);
    for(const value of [NaN,-1,101]){h.owner.value=value;await h.manager.submit(h.owner);}
    h.mailbox.nRequestId=0xffffffff;h.owner.value=20;await h.manager.submit(h.owner);
    assert.match(h.state.feedback,/exhausted/);
    h.component.stStatus.stIdentity.nComponentId=601;await h.manager.submit(h.owner);
    assert.equal(h.state.writes.length,0);assert.equal(h.owner.enabled,false);
});
test('registry/session loss during preflight cancels a pending write',async t=>{
    const h=await harness(t);
    h.state.mailboxHook=()=>h.notify({...h.snapshot,ready:false,components:[]});
    h.owner.value=20;await h.manager.submit(h.owner);
    assert.equal(h.state.writes.length,0);assert.equal(h.owner.enabled,false);
});
test('unacknowledged requests time out once and restore actual speed',async t=>{
    const h=await harness(t);h.state.ack=false;h.state.step=2000;h.owner.value=20;
    await h.manager.submit(h.owner);
    assert.equal(h.state.writes.length,1);assert.equal(h.owner.value,80);assert.match(h.state.feedback,/timed out/);
});
test('connection failures disable the slider; overlapping interactions do not double-submit',async t=>{
    const h=await harness(t);h.owner.value=20;
    await Promise.all([h.manager.submit(h.owner),h.manager.submit(h.owner)]);
    assert.equal(h.state.writes.length,1);
    h.state.offline=true;h.owner.value=30;await h.manager.submit(h.owner);
    assert.equal(h.owner.enabled,false);assert.equal(h.state.writes.length,1);
});

test('view, dependencies and saved mappings use Cell speed without obsolete bindings',()=>{
    const root=path.join(__dirname,'../ROBHMI');
    const view=fs.readFileSync(path.join(root,'Desktop.view'),'utf8');
    const preview=fs.readFileSync(path.join(root,'engineering.html'),'utf8');
    for(const text of [view,preview]){
        assert.ok(!text.includes('GlobalSpeedOverride|BindingMode=TwoWay'));
        assert.ok(!text.includes('MAIN.UR_ALPHA.HMI_COMPONENT_S'));
        assert.ok(text.includes('RobitfCellSpeedManager.submit(ctx.owner)'));
    }
    const config=JSON.parse(fs.readFileSync(path.join(root,'Properties/tchmiconfig.json'),'utf8'));
    assert.equal(config.dependencyFiles.filter(x=>x.name==='Scripts/CellSpeedManager.js').length,1);
    const server=JSON.parse(fs.readFileSync(path.join(root,'Server/TcHmiSrv/TcHmiSrv.Config.default.json'),'utf8'));
    assert.ok(!server.SYMBOLS.GlobalSpeedOverride);
    assert.equal(server.SYMBOLS['ADS.PLC1.GVL_Cell.CELL.HMI_CELL_C'].ACCESS,3);
});
