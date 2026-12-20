/* V2 geometry bridge: CSS owns the sizes and grid tracks; TwinCAT owns the
   runtime dimensions of the controls. No symbol access or control actions. */
(function (global) {
    'use strict';
    if (global.HmiResponsiveLayout) { return; }

    var gridSelector = '[data-hmi-layout-grid]';
    var leafSelector = '[data-hmi-layout-cell]:not([data-hmi-layout-cell="host"])';
    var readoutSelector = '[data-tchmi-type="TcHmi.Controls.Beckhoff.TcHmiTextblock"]';
    var observed = new Set();
    var frame = 0;
    var resizeObserver;
    var mutationObserver;
    var started = false;

    function schedule() {
        if (!frame) { frame = global.requestAnimationFrame(layout); }
    }

    function controlsOf(grid) {
        return Array.from(grid.children).filter(function (child) {
            return child.hasAttribute('data-tchmi-type');
        });
    }

    function depth(element) {
        var value = 0;
        while (element.parentElement) { value++; element = element.parentElement; }
        return value;
    }

    function syncHeight(element, height) {
        var hmi = global.TcHmi;
        if (!hmi || !hmi.Controls || !element.id || !isFinite(height) || height <= 0) { return; }
        var control = hmi.Controls.get(element.id);
        if (!control || typeof control.getHeight !== 'function' || typeof control.setHeight !== 'function') { return; }
        height = Math.max(1, Math.ceil(height));
        var current = control.getHeight();
        if (typeof current !== 'number' || Math.abs(current - height) >= 1) {
            control.setHeight(height);
        }
    }

    function visible(element) {
        return element.getClientRects().length > 0 && element.getBoundingClientRect().width > 0;
    }

    function updateObservers(grids) {
        if (!resizeObserver) { return; }
        var next = new Set();
        grids.forEach(function (grid) {
            next.add(grid);
            controlsOf(grid).forEach(function (child) { next.add(child); });
        });
        observed.forEach(function (element) {
            if (!next.has(element)) { resizeObserver.unobserve(element); }
        });
        next.forEach(function (element) {
            if (!observed.has(element)) { resizeObserver.observe(element); }
        });
        observed = next;
    }

    function layout() {
        frame = 0;
        // Keep command feedback mounted for RequestManager, without a permanent
        // empty row. Judge rendered content, not the initial authoring attribute.
        document.querySelectorAll('[id$="CommandFeedback"]').forEach(function (element) {
            var template = element.querySelector('[class*="TcHmiTextblock-template"]');
            if (!template) { return; }
            var empty = !template.textContent.trim();
            if (empty !== (element.getAttribute('data-hmi-empty-message') === 'true')) {
                element.setAttribute('data-hmi-empty-message', String(empty));
            }
        });
        // An empty live readout is not an unused control. Retain its place and
        // show a neutral missing-value marker without changing the bound text.
        document.querySelectorAll(readoutSelector).forEach(function (element) {
            if (element.id.endsWith('CommandFeedback')) { return; }
            var expression = element.getAttribute('data-tchmi-text') || '';
            if (!element.classList.contains('tchmi-class-hmi-value') && !/%(?:pp|s|f)%/.test(expression)) { return; }
            var template = element.querySelector('[class*="TcHmiTextblock-template"]');
            if (!template) { return; }
            var empty = !template.textContent.trim();
            if (empty !== (element.getAttribute('data-hmi-readout-empty') === 'true')) {
                element.setAttribute('data-hmi-readout-empty', String(empty));
            }
        });
        var grids = Array.from(document.querySelectorAll(gridSelector));
        updateObservers(grids);

        // Short and empty tables need no large reserved blank area. The native
        // grid retains its own scrolling when there are more rows than fit.
        document.querySelectorAll('[data-hmi-layout-cell="table"]').forEach(function (element) {
            if (!visible(element)) { return; }
            var rows = Array.from(element.querySelectorAll('tr'));
            if (!rows.length) { return; }
            var height = Math.max(104, rows.reduce(function (sum, row) { return sum + row.offsetHeight; }, 0) + 16);
            var value = Math.ceil(height) + 'px';
            if (element.style.getPropertyValue('--hmi-table-content-height') !== value) {
                element.style.setProperty('--hmi-table-content-height', value);
            }
        });

        // CSS determines the visible leaf size. Report it to the framework
        // before measuring tracks, without overwriting the CSS policy.
        document.querySelectorAll(leafSelector).forEach(function (element) {
            if (visible(element)) { syncHeight(element, element.offsetHeight); }
        });
        // Keep native DataGrid row height aligned with the same global row token.
        var sample = Array.from(document.querySelectorAll('[data-hmi-layout-cell="row"]')).find(visible);
        if (sample && global.TcHmi && global.TcHmi.Controls) {
            document.querySelectorAll('[data-hmi-layout-cell="table"],[data-hmi-layout-cell="history"]').forEach(function (element) {
                var control = global.TcHmi.Controls.get(element.id);
                var height = sample.offsetHeight;
                if (control && typeof control.setRowHeight === 'function' &&
                    typeof control.getRowHeight === 'function' && height > 0 && control.getRowHeight() !== height) {
                    control.setRowHeight(height);
                }
            });
        }
        // Measure the innermost grids first, so outer content-height hosts grow
        // with their children. Resize observation settles later host updates.
        grids.sort(function (a, b) { return depth(b) - depth(a); });
        grids.forEach(function (grid) {
            if (visible(grid)) { syncHeight(grid, Math.max(1, grid.offsetHeight)); }
        });
    }

    function layoutRelated(node) {
        var selector = gridSelector + ",[data-hmi-layout-cell]";
        return node.nodeType === 1 && (node.matches(selector) || node.querySelector(selector));
    }

    function start() {
        if (started) { return; }
        started = true;
        if (global.ResizeObserver) { resizeObserver = new ResizeObserver(schedule); }
        mutationObserver = new MutationObserver(function (records) {
            if (records.some(function (record) {
                var element = record.target.nodeType === 1 ? record.target : record.target.parentElement;
                if (element && element.closest(readoutSelector)) { return true; }
                if (record.type === 'childList' && element && element.closest('[data-hmi-layout-cell="table"]')) { return true; }
                return Array.from(record.addedNodes).some(layoutRelated) ||
                    Array.from(record.removedNodes).some(layoutRelated);
            })) { schedule(); }
        });
        mutationObserver.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
        global.addEventListener('resize', schedule);
        if (document.fonts && document.fonts.ready) { document.fonts.ready.then(schedule); }
        if (global.TcHmi && global.TcHmi.EventProvider) {
            global.TcHmi.EventProvider.register('System.onControlAttached', schedule);
        }
        schedule();
    }

    global.HmiResponsiveLayout = { refresh: schedule };
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', start, { once: true });
    } else {
        start();
    }
})(window);
