'use strict';

var formats = require('./formats');

var has = Object.prototype.hasOwnProperty;
var isArray = Array.isArray;
var objectToString = Object.prototype.toString;

var hexTable = (function () {
    var array = [];
    for (var i = 0; i < 256; ++i) {
        array[array.length] = '%' + ((i < 16 ? '0' : '') + i.toString(16)).toUpperCase();
    }

    return array;
}());

// parsed arrays stay sparse until `compact`, and `a[n]` alone yields one element with `n` holes before it,
// so walk the indices that hold elements rather than every index below `length`
var arrayIndices = function arrayIndices(arr) {
    var keys = Object.keys(arr);
    var indices = [];
    for (var i = 0; i < keys.length; ++i) {
        var index = parseInt(keys[i], 10);
        if (String(index) === keys[i] && index >= 0 && index < arr.length) {
            indices[indices.length] = index;
        }
    }
    return indices;
};

var compactQueue = function compactQueue(queue) {
    while (queue.length > 1) {
        var item = queue.pop();
        var obj = item.obj[item.prop];

        if (isArray(obj)) {
            var compacted = [];
            var indices = arrayIndices(obj);

            for (var j = 0; j < indices.length; ++j) {
                if (typeof obj[indices[j]] !== 'undefined') {
                    compacted[compacted.length] = obj[indices[j]];
                }
            }

            item.obj[item.prop] = compacted;
        }
    }
};

var arrayToObject = function arrayToObject(source, options) {
    var obj = options && options.plainObjects ? { __proto__: null } : {};
    var indices = arrayIndices(source);
    for (var i = 0; i < indices.length; ++i) {
        if (typeof source[indices[i]] !== 'undefined') {
            obj[indices[i]] = source[indices[i]];
        }
    }

    return obj;
};

// a Date, a RegExp, a Buffer, or another built-in object is a value, like a primitive: `merge` neither merges into it nor reads its keys
var isOpaqueObject = function isOpaqueObject(value) {
    return !!value && typeof value === 'object' && !isArray(value) && objectToString.call(value) !== '[object Object]';
};

var merge = function merge(target, source, options) {
    if (typeof source === 'undefined') {
        return target;
    }

    // `null`, like `''`, `0`, and `false`, is a value to merge, not the absence of one
    if (source === null || (typeof source !== 'object' && typeof source !== 'function') || isOpaqueObject(source)) {
        if (isArray(target)) {
            target[target.length] = source;
        } else if (target && typeof target === 'object' && !isOpaqueObject(target)) {
            if (isOpaqueObject(source)) {
                return [target, source];
            } else if (
                source !== null
                && source !== ''
                && (
                    (options && (options.plainObjects || options.allowPrototypes))
                    || !has.call(Object.prototype, source)
                )
            ) {
                target[source] = true;
            }
        } else {
            return [target, source];
        }

        return target;
    }

    if (!target || typeof target !== 'object' || isOpaqueObject(target)) {
        return [target].concat(source);
    }

    var mergeTarget = target;
    if (isArray(target) && !isArray(source)) {
        mergeTarget = arrayToObject(target, options);
    }

    if (isArray(target) && isArray(source)) {
        Object.keys(source).forEach(function (i) {
            var item = source[i];
            if (has.call(target, i)) {
                var targetItem = target[i];
                if (targetItem && typeof targetItem === 'object' && item && typeof item === 'object') {
                    target[i] = merge(targetItem, item, options);
                } else {
                    target[target.length] = item;
                }
            } else {
                target[i] = item;
            }
        });
        return target;
    }

    return Object.keys(source).reduce(function (acc, key) {
        var value = source[key];

        if (has.call(acc, key)) {
            acc[key] = merge(acc[key], value, options);
        } else {
            acc[key] = value;
        }
        return acc;
    }, mergeTarget);
};

var assign = function assignSingleSource(target, source) {
    return Object.keys(source).reduce(function (acc, key) {
        acc[key] = source[key];
        return acc;
    }, target);
};

var decode = function (str) {
    // With no `%` there is no escape to expand: `decodeURIComponent` is the identity
    // on such a string (and cannot throw). So only `+` -> ' ' remains, and often not even that.
    if (typeof str === 'string' && str.indexOf('%') === -1) {
        return str.indexOf('+') === -1 ? str : str.replace(/\+/g, ' ');
    }

    try {
        return decodeURIComponent(str.replace(/\+/g, ' '));
    } catch (e) {
        return str;
    }
};

var limit = 1024;

// `[A-Za-z0-9_.-]` is left as-is by every format
var reservedChar = /[^\w.-]/;

var isUnreserved = function isUnreserved(c) {
    return (c >= 0x61 && c <= 0x7A)
        || (c >= 0x41 && c <= 0x5A)
        || (c >= 0x30 && c <= 0x39)
        || c === 0x2D
        || c === 0x2E
        || c === 0x5F;
};

/* eslint operator-linebreak: [2, "before"] */

var encode = function encode(str, defaultEncoder, charset, kind, format) {
    // This code was originally written by Brian White (mscdex) for the io.js core querystring library.
    // It has been adapted here for stricter adherence to RFC 3986
    if (str.length === 0 && (typeof str === 'string' || isArray(str))) {
        return str;
    }

    var string = str;
    if (typeof str === 'symbol') {
        string = Symbol.prototype.toString.call(str);
    } else if (typeof str !== 'string') {
        string = String(str);
    }

    // a char loop is cheaper than a regex call on short values, the regex wins on long ones
    var start = 0;
    if (string.length > 16) {
        start = string.search(reservedChar);
        if (start === -1) {
            start = string.length;
        }
    } else {
        while (start < string.length && isUnreserved(string.charCodeAt(start))) {
            start += 1;
        }
    }
    if (start === string.length) {
        return string;
    }

    var out = string.slice(0, start);
    for (var j = start; j < string.length; j += limit) {
        var segment = string.slice(j, j + limit);
        if (j + limit < string.length) {
            var last = segment.charCodeAt(segment.length - 1);
            if (last >= 0xD800 && last <= 0xDBFF) {
                segment = segment.slice(0, -1);
                j -= 1;
            }
        }
        // a string shorter than `limit` is one segment, so build it with `+=` and skip allocating an array;
        // longer strings join each segment's pieces, which keeps the result flat instead of a deep rope of tiny strings
        var arr = string.length >= limit ? [] : null;

        for (var i = 0; i < segment.length; ++i) {
            var c = segment.charCodeAt(i);
            var piece;
            if (
                c === 0x2D // -
                || c === 0x2E // .
                || c === 0x5F // _
                || c === 0x7E // ~
                || (c >= 0x30 && c <= 0x39) // 0-9
                || (c >= 0x41 && c <= 0x5A) // a-z
                || (c >= 0x61 && c <= 0x7A) // A-Z
                || (format === formats.RFC1738 && (c === 0x28 || c === 0x29)) // ( )
            ) {
                piece = segment.charAt(i);
            } else if (c < 0x80) {
                piece = hexTable[c];
            } else if (c < 0x800) {
                piece = hexTable[0xC0 | (c >> 6)]
                    + hexTable[0x80 | (c & 0x3F)];
            } else if (c < 0xD800 || c >= 0xE000) {
                piece = hexTable[0xE0 | (c >> 12)]
                    + hexTable[0x80 | ((c >> 6) & 0x3F)]
                    + hexTable[0x80 | (c & 0x3F)];
            } else {
                var next = segment.charCodeAt(i + 1);
                if (c <= 0xDBFF && next >= 0xDC00 && next <= 0xDFFF) {
                    i += 1;
                    c = 0x10000 + (((c & 0x3FF) << 10) | (next & 0x3FF));

                    piece = hexTable[0xF0 | (c >> 18)]
                        + hexTable[0x80 | ((c >> 12) & 0x3F)]
                        + hexTable[0x80 | ((c >> 6) & 0x3F)]
                        + hexTable[0x80 | (c & 0x3F)];
                } else {
                    // a lone surrogate has no UTF-8 encoding; like `URLSearchParams` and `TextEncoder`, emit U+FFFD
                    piece = '%EF%BF%BD';
                }
            }

            if (arr) {
                arr[arr.length] = piece;
            } else {
                out += piece;
            }
        }

        if (arr) {
            out += arr.join('');
        }
    }

    return out;
};

var compact = function compact(value) {
    var queue = [{ obj: { o: value }, prop: 'o' }];
    var refs = [];

    for (var i = 0; i < queue.length; ++i) {
        var item = queue[i];
        var obj = item.obj[item.prop];

        var keys = Object.keys(obj);
        for (var j = 0; j < keys.length; ++j) {
            var key = keys[j];
            var val = obj[key];
            if (typeof val === 'object' && val !== null && refs.indexOf(val) === -1) {
                queue[queue.length] = { obj: obj, prop: key };
                refs[refs.length] = val;
            }
        }
    }

    compactQueue(queue);

    return value;
};

var isRegExp = function isRegExp(obj) {
    return Object.prototype.toString.call(obj) === '[object RegExp]';
};

var isBuffer = function isBuffer(obj) {
    if (!obj || typeof obj !== 'object') {
        return false;
    }

    return !!(obj.constructor && typeof obj.constructor.isBuffer === 'function' && obj.constructor.isBuffer(obj));
};

var isPrimitive = function isPrimitive(value) {
    return value === null || (typeof value !== 'object' && typeof value !== 'function');
};

module.exports = {
    arrayToObject: arrayToObject,
    assign: assign,
    compact: compact,
    decode: decode,
    encode: encode,
    isBuffer: isBuffer,
    isPrimitive: isPrimitive,
    isRegExp: isRegExp,
    merge: merge
};
