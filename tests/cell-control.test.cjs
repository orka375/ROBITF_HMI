const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname,'../ROBHMI');
const flags = ['bStart','bStop','bReset','bPause','bContinue','bApplyMode','bApplySpeed','bSelectProcess'];
const copy = v => JSON.parse(JSON.stringify(v));
const flush = async () => {for(let i=0;i<25;i++)await Promise.resolve();};
async function harness() {
    const component = {bControlEnabled:true,stStatus:{bSetupValid:true,stIdentity:{nComponentId:10}}};
    const cell = {eMode:2,eState:2,bStartPermitted:true,bResetPermitted:true,bModeChangePermitted:true,bRunning:false,bPaused:false,bStopping:false,bResetting:false,
        nLastHmiRequestId:4000000000,nLastHmiAttemptId:4000000001,bLastHmiAccepted:true,nProcessesRegistered:2,nSelectedProcess:1,
        aProcesses:[{nID:2000,sName:'Demo'},{nID:2001,sName:'Other'}]};
    const mailbox = {nRequestId:4000000002,eModeRequest:2,nProcessSelection:1,lrSpeedOverride:80,...Object.fromEntries(flags.map(f=>[f,false]))};
    const draft = {nCount:2,bAlignDiag:false,bAlignHori:true,sType:0};
    const recipe = {recipeTypeName:'Demo',values:{Recipe:{...draft,nCount:5,sType:1}}};
    const descriptor = {nComponentId:2000,sCategory:'PROCESS',sPlcPath:'GVL_Processes.P_DEMO',sParameterPath:'GVL_Processes.P_DEMO_pp',sParameterSchema:'DEMO_RECIPE',bParameterEditingAllowed:true};
    const snapshot = {ready:true,header:{sSession:'one',nRevision:1},components:[{nComponentId:10,sCategory:'CELL',sType:'CELL'},descriptor]};
    let listener;
    const state = {writes:[],ack:true,reject:'',hook:null,readbackMismatch:false,clock:1800000000000,step:0};
    const window = {RobitfRegistryClient:{subscribe(fn){listener=fn;fn(snapshot);return ()=>{};},diagnosticTargets:()=>[
        {path:'ADS.PLC1.GVL_Cell.CELL',expectedId:10},{path:'ADS.PLC1.GVL_Processes.P_DEMO',expectedId:2000}]},
        RobitfSkillParameterManager:{idle:e=>e.stExecution.bValid===false}};
    const execution = {stExecution:{bValid:false}};
    const TcHmi = {Errors:{NONE:0},Server:{RecipeManagement:{getRecipe(name,folder,cb){cb({error:0,value:copy(recipe)});return {error:0};}}},Symbol:{
        readEx2(symbol,cb){
            if(state.hook)state.hook(symbol);
            let value = symbol.includes('HMI_CELL_C')?mailbox:symbol.includes('HMI_CELL_S')?cell:
                symbol.includes('HMI_EXECUTABLE_V2_S')?execution:symbol.includes('P_DEMO_pp')?{...draft,...(state.readbackMismatch?{nCount:1}:{})}:
                symbol.includes('P_DEMO.HMI_COMPONENT_S')?{stStatus:{stIdentity:{nComponentId:2000}}}:component;
            cb({error:0,value:copy(value)});
        },
        writeEx(symbol,value,cb){
            state.writes.push({symbol,value:copy(value)});
            if(symbol.includes('P_DEMO_pp'))Object.assign(draft,value);
            else if(state.ack){
                Object.assign(mailbox,value);flags.forEach(f=>mailbox[f]=false);
                cell.nLastHmiAttemptId=value.nRequestId;cell.nLastHmiRequestId=value.nRequestId;cell.bLastHmiAccepted=!state.reject;cell.stLastHmiError={sMessage:state.reject};
                if(!state.reject&&value.bSelectProcess)cell.nSelectedProcess=value.nProcessSelection;
            }
            cb({error:0});
        }
    }};
    class Clock extends Date {static now(){state.clock+=state.step;return state.clock;}}
    const timeout = (fn,ms) => {const handle=setTimeout(fn,ms);if(ms>=500)handle.unref();return handle;};
    vm.runInNewContext(fs.readFileSync(path.join(root,'Scripts/CellControlManager.js'),'utf8'),{window,TcHmi,Date:Clock,setTimeout:timeout,clearTimeout,console});
    const manager=window.RobitfCellControlManager;
    let view;manager.subscribe(s=>{view=s;});await flush();
    return {manager,component,cell,mailbox,state,recipe,draft,execution,snapshot,descriptor,notify:s=>listener(s),view:()=>view};
}
test('attachment reads identity and status without writes; all commands carry exactly one flag',async()=>{
    const h=await harness();assert.equal(h.state.writes.length,0);assert.equal(h.view().valid,true);
    for(const flag of flags){
        h.cell.bRunning=flag==='bPause';h.cell.bPaused=flag==='bContinue';
        await h.manager.command(flag,{eModeRequest:2,nProcessSelection:1,lrSpeedOverride:20});
        const request=h.state.writes.at(-1);assert.match(request.symbol,/HMI_CELL_C/);
        assert.ok(request.value.nRequestId>4000000002);
        assert.deepEqual(flags.filter(f=>request.value[f]),[flag]);
    }
    assert.equal(new Set(h.state.writes.map(w=>w.value.nRequestId)).size,8);
});
test('whole process controls select the registered process and dispatch via CELL, including Stop',async()=>{
    const h=await harness();h.cell.nSelectedProcess=2;
    await h.manager.processCommand(2000,'bExecute');
    assert.deepEqual(h.state.writes.map(w=>flags.find(f=>w.value[f])),['bSelectProcess','bStart']);
    await h.manager.processCommand(2000,'bAbort');assert.equal(h.state.writes.at(-1).value.bStop,true);
    h.cell.nSelectedProcess=2;await assert.rejects(h.manager.processCommand(2000,'bAbort'),/not the selected/);
    await assert.rejects(h.manager.processCommand(999,'bExecute'),/not registered/);
});
test('fresh permission, mailbox, identity, payload and ID checks prevent invalid writes',async()=>{
    const h=await harness();h.cell.bStartPermitted=false;
    await assert.rejects(h.manager.command('bStart'),/not currently permitted/);
    h.component.bControlEnabled=false;await assert.rejects(h.manager.command('bStop'),/not currently permitted/);
    h.component.bControlEnabled=true;h.mailbox.bStop=true;
    await assert.rejects(h.manager.command('bReset'),/mailbox busy/);h.mailbox.bStop=false;
    for(const [flag,payload] of [['bApplyMode',{eModeRequest:7}],['bSelectProcess',{nProcessSelection:9}],['bApplySpeed',{lrSpeedOverride:-1}]])await assert.rejects(h.manager.command(flag,payload));
    h.mailbox.nRequestId=0xffffffff;await assert.rejects(h.manager.command('bStop'),/exhausted/);
    h.component.stStatus.stIdentity.nComponentId=11;await assert.rejects(h.manager.command('bStop'),/identity/);
    assert.equal(h.state.writes.length,0);
});
test('PLC rejection and timeout are shown without automatic replay',async()=>{
    const h=await harness();h.state.reject='Application inhibit';
    await assert.rejects(h.manager.command('bStart'),/Application inhibit/);assert.equal(h.state.writes.length,1);
    h.state.reject='';h.state.ack=false;h.state.step=2500;
    await assert.rejects(h.manager.command('bStop'),/timed out/);assert.equal(h.state.writes.length,2);
    assert.match(h.view().message,/inspect PLC status/);
});
test('registry loss during preflight cancels submission',async()=>{
    const h=await harness();h.state.hook=s=>{if(s.includes('HMI_CELL_C'))h.notify({...h.snapshot,ready:false,components:[]});};
    await assert.rejects(h.manager.command('bStart'),/session changed/);assert.equal(h.state.writes.length,0);
});
test('process view changes and selected process changes cancel direct Start',async()=>{
    const h=await harness();let attached=true;
    h.state.hook=s=>{if(s.includes('HMI_CELL_C'))attached=false;};
    await assert.rejects(h.manager.processCommand(2000,'bExecute',()=>attached),/view changed/);
    assert.equal(h.state.writes.length,0);
    let reads=0;h.state.hook=s=>{if(s.includes('HMI_CELL_S')&&++reads===2)h.cell.nSelectedProcess=2;};
    await assert.rejects(h.manager.processCommand(2000,'bExecute'),/selection or view changed/);
    assert.equal(h.state.writes.length,0);
});
test('Stop remains available and is serialized after an in-flight request',async()=>{
    const h=await harness();
    const start=h.manager.command('bStart');const stop=h.manager.command('bStop');
    await assert.rejects(h.manager.command('bReset'),/pending/);
    await Promise.all([start,stop]);
    assert.deepEqual(h.state.writes.map(w=>flags.find(f=>w.value[f])),['bStart','bStop']);
});
test('recipe loading writes one complete draft and verifies readback without starting',async()=>{
    const h=await harness();await h.manager.loadRecipe('A_LOT_OF_BLUE');
    assert.equal(h.state.writes.length,1);assert.equal(h.state.writes[0].symbol,'%s%ADS.PLC1.GVL_Processes.P_DEMO_pp%/s%');
    assert.deepEqual(h.draft,h.recipe.values.Recipe);assert.match(h.view().message,/Draft verified/);
    h.state.readbackMismatch=true;await assert.rejects(h.manager.loadRecipe('A_LOT_OF_BLUE'),/readback differs/);
});
test('recipes reject locked, incompatible, invalid, active and stale selection cases',async()=>{
    const h=await harness();h.recipe.locked=true;await assert.rejects(h.manager.loadRecipe('test'),/locked/);h.recipe.locked=false;
    h.recipe.values.Recipe.sType=2;await assert.rejects(h.manager.loadRecipe('test'),/Invalid demonstration/);h.recipe.values.Recipe.sType=1;
    h.cell.bRunning=true;await assert.rejects(h.manager.loadRecipe('test'),/active/);h.cell.bRunning=false;
    h.execution.stExecution.bValid=true;await assert.rejects(h.manager.loadRecipe('test'),/executing/);h.execution.stExecution.bValid=false;
    h.state.hook=s=>{if(s.includes('P_DEMO.HMI_COMPONENT_S'))h.cell.nSelectedProcess=2;};
    await assert.rejects(h.manager.loadRecipe('test'),/changed/);assert.equal(h.state.writes.length,0);
});
test('migrated named recipes match current PLC enum, complete mapped draft, navigation and build resources',()=>{
    const config=JSON.parse(fs.readFileSync(path.join(root,'Server/TcHmiRecipeManagement/TcHmiRecipeManagement.Config.default.json'),'utf8'));
    assert.equal(config.recipeTypeList.Demo.members.Recipe.symbol,'ADS.PLC1.GVL_Processes.P_DEMO_pp');
    assert.ok(!config.recipeTypeList.Dummy);assert.ok(!config.recipeList.A_LOT_OF_RED);
    for(const recipe of Object.values(config.recipeList))assert.ok([0,1].includes(recipe.values.Recipe.sType));
    const ui=fs.readFileSync(path.join(root,'Pages/CellControl.content'),'utf8');
    for(const name of ['CellMode','CellProcess','CellRecipe','CellLoadRecipe','Cell_bStart','Cell_bStop','Cell_bPause','Cell_bContinue','Cell_bReset'])assert.ok(ui.includes('id="'+name+'"'));
    const shell=fs.readFileSync(path.join(root,'Desktop.view'),'utf8');assert.ok(shell.includes('GlobalCellStop'));assert.ok(!shell.includes('CELL control not connected'));
    const project=fs.readFileSync(path.join(root,'ROBHMI.hmiproj'),'utf8');assert.ok(project.includes('Pages\\CellControl.content'));assert.ok(project.includes('Scripts\\CellControlManager.js'));
});
