/* Run: node Tests/responsive-text.cjs (requires Playwright + Chromium).
   Tests browser layout/observers with control-template fixtures, not TwinCAT. */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
(async () => {
    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const host = (id, classes, text, width=180, height=32, type='TcHmiTextblock') =>
        `<div id="${id}" data-tchmi-type="TcHmi.Controls.Beckhoff.${type}" class="${classes.split(' ').map(c=>'tchmi-class-'+c).join(' ')}" style="width:${width}px;height:${height}px"><div class="TcHmi_Controls_Beckhoff_${type}-template"><span>${text}</span></div></div>`;
    await page.setContent(`<style>*{box-sizing:border-box}body{font-family:Arial} [class$="-template"]{width:100%;height:100%;display:flex;align-items:center;white-space:nowrap} input{width:100%;height:100%;padding:0 4px;border:0}</style>
        ${host('label','hmi-label','Operational')}
        ${host('title','hmi-title','MANIPULATOR JOG',190,32)}
        ${host('small','hmi-value','123.456',90,20)}
        ${host('action','hmi-action','MOVE',100,44)}
        ${host('danger','hmi-action hmi-danger','STOP',100,44)}
        ${host('disabled','hmi-action hmi-danger','STOP',100,44)}
        ${host('long','hmi-label','A very long translated operator status',90,28)}
        ${host('hidden','hmi-label','Hidden control becomes visible',150,28)}
        <div id="input" data-tchmi-type="TcHmi.Controls.Beckhoff.TcHmiTextbox" class="tchmi-class-hmi-value" style="width:160px;height:30px"><div class="TcHmi_Controls_Beckhoff_TcHmiTextbox-template"><input value="123.45"></div></div>`);
    await page.addStyleTag({content:fs.readFileSync(path.join(root,'Themes/Base/BaseStyle.css'),'utf8')});
    await page.addStyleTag({content:fs.readFileSync(path.join(root,'Styles/Controls.css'),'utf8')});
    await page.evaluate(()=>{document.querySelector('#hidden').style.display='none';document.querySelector('#disabled').setAttribute('aria-disabled','true');});
    await page.addScriptTag({content:fs.readFileSync(path.join(root,'Scripts/ResponsiveText.js'),'utf8')});
    await page.waitForTimeout(120);
    const size = id => page.$eval('#'+id, e=>parseFloat(getComputedStyle(e.querySelector('span,input')||e).fontSize));
    assert.equal(await size('action'),16);
    assert.equal(await size('label'),14);
    assert((await size('small'))>=12 && (await size('small'))<=14);
    assert.equal(await size('long'),12);
    assert.equal(await page.$eval('#long',e=>e.dataset.hmiTextOverflow),'true');
    assert.match(await page.$eval('#long',e=>e.title),/translated operator status/);
    assert.notEqual(await page.$eval('#danger',e=>getComputedStyle(e).backgroundColor),await page.$eval('#action',e=>getComputedStyle(e).backgroundColor));
    assert.notEqual(await page.$eval('#disabled',e=>getComputedStyle(e).backgroundColor),await page.$eval('#danger',e=>getComputedStyle(e).backgroundColor));
    // Shrink when resized, restore when space returns.
    await page.$eval('#title',e=>e.style.width='150px');await page.waitForTimeout(100);
    const smaller=await size('title');assert(smaller>=12 && smaller<18);
    await page.$eval('#title',e=>e.style.width='400px');await page.waitForTimeout(100);assert.equal(await size('title'),18);
    await page.setViewportSize({width:800,height:600});await page.waitForTimeout(100);assert((await size('action'))<16 && (await size('action'))>=12);
    // PLC-style DOM updates and input property updates without an input event.
    await page.$eval('#label span',e=>e.textContent='A dynamically updated long state name');await page.waitForTimeout(100);assert((await size('label'))<14);
    await page.$eval('#input input',e=>e.value='12345678901234567890123456789');await page.waitForTimeout(650);assert.equal(await size('input'),12);
    await page.$eval('#hidden',e=>e.style.display='block');await page.waitForTimeout(100);assert((await size('hidden'))>=12);
    await page.evaluate(()=>{const e=document.createElement('div');e.id='new';e.className='tchmi-class-hmi-label';e.setAttribute('data-tchmi-type','TcHmi.Controls.Beckhoff.TcHmiTextblock');e.style.cssText='width:200px;height:30px';e.innerHTML='<div class="TcHmi_Controls_Beckhoff_TcHmiTextblock-template"><span>Added after navigation</span></div>';document.body.append(e);});
    await page.waitForTimeout(100);assert((await size('new'))>=12);
    // Restart/cleanup and a theme swap must remain functional.
    await page.evaluate(()=>{document.querySelector('#new').remove();window.HmiResponsiveText.stop();window.HmiResponsiveText.start();});
    await page.addStyleTag({content:fs.readFileSync(path.join(root,'Themes/Base-Dark/Base-DarkStyle.css'),'utf8')});await page.waitForTimeout(100);
    assert.equal(await page.$eval('#action',e=>getComputedStyle(e).backgroundColor),'rgb(49, 95, 128)');
    assert.equal(await page.$eval('#danger',e=>getComputedStyle(e).backgroundColor),'rgb(150, 63, 54)');
    assert.equal(await page.$eval('#long',e=>getComputedStyle(e).fontSize),'12px');
    assert.deepEqual(errors,[]);
    await browser.close();
    console.log('PASS: font bounds, restore, viewport resize, 20px rows, dynamic text/input, hidden/new controls, disabled/danger states, restart and both palettes');
})().catch(error=>{console.error(error);process.exit(1);});
