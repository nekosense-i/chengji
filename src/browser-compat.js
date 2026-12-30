/* Run before scoped storage, login and score initialization on classroom browsers. */
(() => {
    'use strict';
    function supply(target, key, value) {
        if (typeof target[key] !== 'function') {
            Object.defineProperty(target, key, {value, writable:true, configurable:true});
        }
    }
    supply(Object, 'hasOwn', (record,key) => Object.prototype.hasOwnProperty.call(record,key));
    supply(Array.prototype, 'at', function(index) {
        const i = Math.trunc(index) || 0;
        const offset = i < 0 ? this.length+i : i;
        return offset < 0 || offset >= this.length ? undefined : this[offset];
    });
    supply(Array.prototype, 'findLast', function(predicate, receiver) {
        if (typeof predicate !== 'function') throw new TypeError('Expected a predicate');
        for (let i=this.length-1; i>=0; i--) {
            const value = this[i];
            if (predicate.call(receiver,value,i,this)) return value;
        }
    });
    // Use the browser's secure random source for operation IDs, including file://.
    supply(crypto, 'randomUUID', () => {
        const bytes = crypto.getRandomValues(new Uint8Array(16));
        bytes[6] = (bytes[6] & 15) | 64;
        bytes[8] = (bytes[8] & 63) | 128;
        const hex = Array.from(bytes, b => b.toString(16).padStart(2,'0')).join('');
        return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
    });

    // Only grade records, roster data and templates use this fallback. Keep missing
    // fields distinct from null and preserve zero scores and explicit false flags.
    window.gk2CloneRecord = globalThis.structuredClone || function clone(value) {
        if (value === null || typeof value !== 'object') return value;
        if (Array.isArray(value)) return value.map(clone);
        return Object.fromEntries(Object.entries(value).map(([key,item]) => [key,clone(item)]));
    };
})();
