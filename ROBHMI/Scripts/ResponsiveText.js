/* Fit actual rendered text, not the designer viewport. No PLC/control actions. */
(function (global) {
    'use strict';
    if (global.HmiResponsiveText) { return; }
    var selector = ['TcHmiTextblock', 'TcHmiButton', 'TcHmiTextbox', 'TcHmiInput', 'TcHmiNumericInput', 'TcHmiCombobox']
        .map(function (type) { return '[data-tchmi-type="TcHmi.Controls.Beckhoff.' + type + '"]'; }).join(',');
    var controls = new Map();
    var pending = new Set();
    var frame = 0;
    var canvas = document.createElement('canvas');
    var context = canvas.getContext('2d');
    var resizeObserver;
    var mutationObserver;
    var inputTimer;
    function number(value, fallback) { var n = parseFloat(value); return isFinite(n) ? n : fallback; }
    function preferred(host) {
        var style = global.getComputedStyle(host);
        var min = Math.max(12, number(style.getPropertyValue('--hmi-font-min'), 12));
        var max = Math.max(min, number(style.getPropertyValue('--hmi-text-size'), 14));
        // Moderate screen responsiveness; local fitting is still authoritative.
        return { min: min, max: Math.max(min, max * Math.min(1, Math.max(0.85, global.innerWidth / 1280))) };
    }
    function contentBox(element) {
        var s = global.getComputedStyle(element);
        return { width: element.clientWidth - number(s.paddingLeft, 0) - number(s.paddingRight, 0),
            height: element.clientHeight - number(s.paddingTop, 0) - number(s.paddingBottom, 0) };
    }
    function textNodes(host) {
        var nodes = [];
        var scope = host.querySelector('[class*="TcHmiCombobox-template-select-content"]') || host;
        var walker = document.createTreeWalker(scope, global.NodeFilter.SHOW_TEXT);
        var node;
        while ((node = walker.nextNode())) {
            var parent = node.parentElement;
            if (!node.nodeValue.trim() || !parent || parent.closest('script,style') || !parent.getClientRects().length) { continue; }
            if (parent.closest(selector) === host) { nodes.push(node); }
        }
        return nodes;
    }
    function fits(host) {
        var box = contentBox(host);
        var input = host.querySelector('input:not([type="hidden"]),textarea');
        if (input && input.getClientRects().length) {
            var inputBox = contentBox(input);
            var style = global.getComputedStyle(input);
            context.font = style.fontStyle + ' ' + style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
            var text = input.value || input.placeholder || '';
            var width = context.measureText(text).width + Math.max(0, text.length - 1) * number(style.letterSpacing, 0);
            return width <= Math.min(box.width, inputBox.width) - 2 && number(style.lineHeight, number(style.fontSize, 14) * 1.2) <= Math.min(box.height, inputBox.height) + 0.5;
        }
        var nodes = textNodes(host);
        var left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
        nodes.forEach(function (node) {
            var range = document.createRange();
            range.selectNodeContents(node);
            var rect = range.getBoundingClientRect();
            left = Math.min(left, rect.left); right = Math.max(right, rect.right);
            top = Math.min(top, rect.top); bottom = Math.max(bottom, rect.bottom);
            // Measure against the control template, not a shrink-to-fit text
            // container. Its rounded clientWidth otherwise makes even a short
            // word fail at every font size. Combobox content excludes its arrow.
            var template = host.querySelector('[class*="TcHmiCombobox-template-select-content"]') ||
                host.querySelector('[class*="-template"]');
            if (template && host.contains(template) && template.clientWidth > 0) {
                var inner = contentBox(template);
                box.width = Math.min(box.width, inner.width);
                if (inner.height > 0) { box.height = Math.min(box.height, inner.height); }
            }
        });
        return !nodes.length || (right - left <= box.width + 0.5 && bottom - top <= box.height + 0.5);
    }
    function setSize(host, size) {
        var value = String(Math.round(size * 10) / 10);
        if (host.style.getPropertyValue('--hmi-font-size') !== value) { host.style.setProperty('--hmi-font-size', value); }
    }
    function fit(host) {
        if (!host.isConnected || !host.getClientRects().length || host.clientWidth <= 0 || host.clientHeight <= 0) { return; }
        var bounds = preferred(host), low = bounds.min, high = bounds.max;
        setSize(host, high);
        // Let authored readouts grow vertically for their current wrapped text.
        // The page scrolls; status/error strings never need tiny inner scrollbars.
        var cell = host.getAttribute('data-hmi-layout-cell');
        if (cell && ['row', 'message', 'detail', 'title'].indexOf(cell) !== -1 &&
            host.matches('[data-tchmi-type="TcHmi.Controls.Beckhoff.TcHmiTextblock"]') &&
            !host.classList.contains('tchmi-class-hmi-action')) {
            var textContainer = host.querySelector('[class*="TcHmiTextblock-template-text-container"]');
            if (textContainer) {
                var chrome = host.offsetHeight - contentBox(host).height;
                var needed = Math.ceil(textContainer.scrollHeight + chrome + 2) + 'px';
                if (host.style.getPropertyValue('--hmi-readout-height') !== needed) {
                    host.style.setProperty('--hmi-readout-height', needed);
                }
            }
        }
        if (!fits(host)) {
            setSize(host, low);
            if (fits(host)) {
                // Six bounded steps; always finish on a tested fitting value.
                for (var i = 0; i < 6 && high - low > 0.1; i++) {
                    var mid = Math.floor((low + high) * 5) / 10;
                    setSize(host, mid);
                    if (fits(host)) { low = mid; } else { high = mid; }
                }
            }
            setSize(host, low);
        }
        var overflow = !fits(host);
        if (overflow) { host.setAttribute('data-hmi-text-overflow', 'true'); }
        else { host.removeAttribute('data-hmi-text-overflow'); }
        var state = controls.get(host);
        var input = host.querySelector('input:not([type="hidden"]),textarea');
        var fullText = input ? input.value : textNodes(host).map(function (n) { return n.nodeValue.trim(); }).join(' ');
        // Do not replace a tooltip configured by the author/control.
        if (state && state.ownsTitle && host.title !== state.lastTitle) { state.ownsTitle = false; }
        if (state && (!host.getAttribute('title') || state.ownsTitle)) {
            if (overflow) { host.title = fullText; state.lastTitle = fullText; state.ownsTitle = true; }
            else if (state.ownsTitle) { host.removeAttribute('title'); state.ownsTitle = false; }
        }
    }
    function flush() {
        frame = 0;
        pending.forEach(function (host) { if (controls.has(host)) { fit(host); } });
        pending.clear();
    }
    function schedule(host) {
        if (!host || !controls.has(host)) { return; }
        pending.add(host);
        if (!frame) { frame = global.requestAnimationFrame(flush); }
    }
    function refresh() { controls.forEach(function (_, host) { schedule(host); }); }
    function scan(root) {
        if (!root || root.nodeType !== 1) { return; }
        var found = Array.prototype.slice.call(root.querySelectorAll(selector));
        if (root.matches(selector)) { found.push(root); }
        found.forEach(function (host) {
            if (!controls.has(host)) { controls.set(host, { ownsTitle: false, inputValue: undefined }); if (resizeObserver) { resizeObserver.observe(host); } }
            schedule(host);
        });
    }
    function withoutFont(style) { return (style || '').replace(/--hmi-(?:font-size|readout-height)\s*:[^;]+;?/g, '').trim(); }
    function start() {
        if (resizeObserver || mutationObserver) { return; }
        if (global.ResizeObserver) { resizeObserver = new global.ResizeObserver(function (entries) { entries.forEach(function (e) { schedule(e.target); }); }); }
        scan(document.documentElement);
        mutationObserver = new global.MutationObserver(function (records) {
            records.forEach(function (r) {
                if (r.type === 'attributes' && r.attributeName === 'style' && withoutFont(r.oldValue) === withoutFont(r.target.getAttribute('style'))) { return; }
                var target = r.target.nodeType === 1 ? r.target : r.target.parentElement;
                if (r.type === 'childList') { r.addedNodes.forEach(scan); }
                if (r.type === 'attributes' && r.attributeName === 'data-tchmi-type') { scan(target); }
                var host = target && target.closest(selector);
                if (host) { schedule(host); }
                // Ancestor visibility/class changes affect descendants and theme switches.
                if (r.type === 'attributes' && !host && target) { target.querySelectorAll(selector).forEach(schedule); }
            });
            controls.forEach(function (_, host) {
                if (!host.isConnected) { if (resizeObserver) { resizeObserver.unobserve(host); } controls.delete(host); pending.delete(host); }
            });
        });
        mutationObserver.observe(document.documentElement, { childList: true, subtree: true, characterData: true,
            attributes: true, attributeOldValue: true, attributeFilter: ['class', 'style', 'data-tchmi-text', 'data-tchmi-visibility', 'data-tchmi-type'] });
        global.addEventListener('resize', refresh);
        document.addEventListener('input', onInput);
        document.addEventListener('change', onInput);
        // Framework value setters may update an input property without a DOM mutation.
        inputTimer = global.setInterval(function () {
            controls.forEach(function (state, host) {
                var input = host.querySelector('input:not([type="hidden"]),textarea');
                if (input && input.value !== state.inputValue) { state.inputValue = input.value; schedule(host); }
            });
        }, 500);
        if (document.fonts) { document.fonts.ready.then(refresh); document.fonts.addEventListener('loadingdone', refresh); }
    }
    function onInput(event) { schedule(event.target.closest(selector)); }
    function stop() {
        if (mutationObserver) { mutationObserver.disconnect(); mutationObserver = null; }
        if (resizeObserver) { resizeObserver.disconnect(); resizeObserver = null; }
        global.clearInterval(inputTimer);
        global.cancelAnimationFrame(frame); frame = 0;
        global.removeEventListener('resize', refresh);
        document.removeEventListener('input', onInput); document.removeEventListener('change', onInput);
        if (document.fonts) { document.fonts.removeEventListener('loadingdone', refresh); }
        controls.forEach(function (state, host) { host.style.removeProperty('--hmi-font-size'); host.style.removeProperty('--hmi-readout-height'); host.removeAttribute('data-hmi-text-overflow'); if (state.ownsTitle && host.title === state.lastTitle) { host.removeAttribute('title'); } });
        controls.clear(); pending.clear();
    }
    global.HmiResponsiveText = { refresh: refresh, start: start, stop: stop };
    if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', start, { once: true }); } else { start(); }
})(window);
