(function () {
    'use strict';

    var activeBindings = Object.create(null);

    function unbind(controlId) {
        var binding = activeBindings[controlId];
        if (!binding) return;
        binding.cancelled = true;
        if (binding.timer) clearTimeout(binding.timer);
        if (binding.observer) binding.observer.disconnect();
        [binding.listWatch].forEach(function (handle) {
            if (typeof handle === 'function') handle();
            else if (handle && typeof handle.destroy === 'function') handle.destroy();
        });
        delete activeBindings[controlId];
    }

    function bind(sourceControlId, listExpression) {
        unbind(sourceControlId);
        var binding = { cancelled: false, attempts: 0 };
        activeBindings[sourceControlId] = binding;

        function connect() {
            if (binding.cancelled) return;
            var owner = TcHmi.Controls.get(sourceControlId);
            var root = owner && owner.getElement()
                ? owner.getElement().closest('[data-tchmi-type="TcHmi.Controls.System.TcHmiUserControl"]')
                : null;
            var pointEl = root && root.length ? root.find('[id$="PointManagerPointSelector"]') : null;
            var selector = pointEl && pointEl.length ? TcHmi.Controls.get(pointEl.attr('id')) : null;

            if (!selector) {
                binding.attempts++;
                if (binding.attempts <= 40) binding.timer = setTimeout(connect, 100);
                else console.error('PointManager: point selector not found', sourceControlId);
                return;
            }

            if (typeof MutationObserver !== 'undefined' && root && root.length) {
                binding.observer = new MutationObserver(function () {
                    if (!document.documentElement.contains(root[0])) unbind(sourceControlId);
                });
                binding.observer.observe(document.documentElement, { childList: true, subtree: true });
            }

            // SETUP.HMI_SelectedPointList is updated after every unit selection.
            // This flat ADS variable works for UR, MECA and both axes, unlike
            // watching a symbol through two layers of PLC REFERENCE TO values.
            binding.listWatch = new TcHmi.Symbol(listExpression).watch(function (data) {
                if (binding.cancelled) return;
                if (!data || data.error !== TcHmi.Errors.NONE || !Array.isArray(data.value)) {
                    console.error('PointManager: selected point list subscription failed', data);
                    return;
                }
                var seenIds = Object.create(null);
                var items = [];
                data.value.forEach(function (entry) {
                    var id = entry ? Number(entry.id) : 0;
                    var label = entry && typeof entry.text === 'string' ? entry.text : '';
                    if (Number.isInteger(id) && id >= 1 && id <= data.value.length &&
                        label.length > 0 && !seenIds[id]) {
                        seenIds[id] = true;
                        items.push({ id: id, text: label, value: Number(entry.value) });
                    }
                });
                selector.setSrcData(items);
            });

        }

        connect();
        return binding;
    }

    window.PointManager = { bind: bind, unbind: unbind };
})();
