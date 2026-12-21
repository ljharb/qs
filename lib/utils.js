'use strict';

var formats = require('./formats');
var getSideChannel = require('side-channel');
var defineProperty = require('es-define-property');

var has = Object.prototype.hasOwnProperty;
var isArray = Array.isArray;
var getPrototypeOf = Object.getPrototypeOf;
var objectToString = Object.prototype.toString;
var isConcatSpreadable = typeof Symbol === 'function' && typeof Symbol.isConcatSpreadable === 'symbol' && Symbol.isConcatSpreadable;

// Track objects created from arrayLimit overflow using side-channel
// Stores the current max numeric index for O(1) lookup
var overflowChannel = getSideChannel();

var markOverflow = function markOverflow(obj, maxIndex) {
    overflowChannel.set(obj, maxIndex);
    return obj;
};

var isOverflow = function isOverflow(obj) {
    return overflowChannel.has(obj);
};

var getMaxIndex = function getMaxIndex(obj) {
    return overflowChannel.get(obj);
};

var setMaxIndex = function setMaxIndex(obj, maxIndex) {
    overflowChannel.set(obj, maxIndex);
};

// Track containers produced by a `strictMerge` conflict wrap, and their current max numeric index,
// so repeated conflicts on one path append instead of nesting a new wrapper each time
var conflictChannel = getSideChannel();

var markConflict = function markConflict(obj, maxIndex) {
    conflictChannel.set(obj, maxIndex);
    return obj;
};

var isConflict = function isConflict(obj) {
    return conflictChannel.has(obj);
};

var getConflictIndex = function getConflictIndex(obj) {
    return conflictChannel.get(obj);
};

// Track containers produced by a `[]` segment with nested keys so `merge` can apply the Rails
// array-of-objects rule (start a new element when a key repeats within the current one)
var bracketArrayChannel = getSideChannel();

var markBracketArray = function markBracketArray(obj) {
    bracketArrayChannel.set(obj, true);
    return obj;
};

var isBracketArray = function isBracketArray(obj) {
    return bracketArrayChannel.has(obj);
};

// an overflow object that began as an object, or that holds a named key, is an object past `arrayLimit`, not a stand-in for an array
var namedOverflowChannel = getSideChannel();

var markNamedOverflow = function markNamedOverflow(obj) {
    namedOverflowChannel.set(obj, true);
};

var isIndexKey = function isIndexKey(key) {
    var index = parseInt(key, 10);
    return String(index) === key && index >= 0;
};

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

var isPlainContainer = function isPlainContainer(value) {
    if (!value || typeof value !== 'object') {
        return false;
    }
    if (isArray(value)) {
        return true;
    }
    var proto = getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
};

var compactTarget = function compactTarget(value, root, targets, queue, counts) {
    if (value === root || !isPlainContainer(value)) {
        return value;
    }
    var target = targets.get(value);
    if (typeof target === 'undefined') {
        // a shared container is compacted from this parse's copy of it (see `ownTarget`), so the caller's container is left as it was
        var source = value;
        if (counts && counts.shared) {
            // eslint-disable-next-line no-use-before-define
            source = isArray(value) ? copyOf(value, counts) : resultFor(value, counts);
        }
        target = source === value ? target : targets.get(source);
        if (typeof target === 'undefined') {
            target = isArray(source) ? [] : source;
            targets.set(source, target);
            queue[queue.length] = { source: source, target: target };
        }
        if (source !== value) {
            targets.set(value, target);
        }
    }
    return target;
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

var setProperty = function setProperty(obj, key, value) {
    if (key === '__proto__' && defineProperty) {
        defineProperty(obj, key, {
            configurable: true,
            enumerable: true,
            value: value,
            writable: true
        });
    } else {
        obj[key] = value;
    }
};

var maxNumericIndex = function maxNumericIndex(obj, min) {
    var max = min;
    var keys = Object.keys(obj);
    for (var i = 0; i < keys.length; ++i) {
        var num = parseInt(keys[i], 10);
        if (String(num) === keys[i] && num > max) {
            max = num;
        }
    }

    return max;
};

// without `WeakMap`, a side channel can fall back to searching a list, which costs more than counting the array again
var canKeepCounts = typeof WeakMap === 'function';

// parsed arrays stay sparse until `compact`, so `length` would count the holes left by indices like `a[19]`.
// an array `merge` appends to is counted again on every later merge, so one parse keeps each count in `counts.channel`
// and moves it as elements arrive, rather than walking the array from index 0 every time;
// `counts` lives only as long as that parse, since the caller can change an array between parses
var countElements = function countElements(arr, counts) {
    var count = counts && counts.channel ? counts.channel.get(arr) : void undefined;
    if (typeof count === 'undefined') {
        count = 0;
        for (var i = 0; i < arr.length; ++i) {
            if (has.call(arr, i)) {
                count += 1;
            }
        }
        if (counts && canKeepCounts) {
            counts.channel = counts.channel || getSideChannel();
            counts.channel.set(arr, count);
        }
    }
    return count;
};

// store an element in an array, moving a count already taken along with it; a key `countElements`
// would not count, such as a name or a number too large to be an array index, leaves the count where it is
var setElement = function setElement(arr, key, value, counts) {
    arr[key] = value;
    if (counts && counts.channel) {
        var count = counts.channel.get(arr);
        var index = parseInt(key, 10);
        if (typeof count === 'number' && String(index) === String(key) && index >= 0 && index < arr.length) {
            counts.channel.set(arr, count + 1);
        }
    }
};

var limitedPair = function limitedPair(first, second, options) {
    var pair = [first, second];
    if (options && typeof options.arrayLimit === 'number' && pair.length > options.arrayLimit) {
        if (options.throwOnLimitExceeded) {
            throw new RangeError('Array limit exceeded. Only ' + options.arrayLimit + ' element' + (options.arrayLimit === 1 ? '' : 's') + ' allowed in an array.');
        }
        return markOverflow(arrayToObject(pair, options), 1);
    }
    return pair;
};

// a Date, a RegExp, a Buffer, or another built-in object is a value, like a primitive: `merge` neither merges into it nor reads its keys
var isOpaqueObject = function isOpaqueObject(value) {
    return !!value && typeof value === 'object' && !isArray(value) && objectToString.call(value) !== '[object Object]';
};

// a plain container `parse` did not create (a `decoder` result or `emptyValue`) is shared, along with every plain container inside it,
// since `merge` and `combine` move those into containers `parse` builds: `merge`, `combine`, and `compact` change a shallow copy of a
// shared container instead, so the caller's value is never changed, and one parse cannot grow a container that is also its own source.
// a container `parse` copied from object input and reached from more than one place is `repeated`: it is only copied before a merge into it.
// a class instance cannot be copied faithfully, so it is not shared
var share = function share(value, counts, repeated) {
    if (!counts || !value || typeof value !== 'object' || !isPlainContainer(value) || isOpaqueObject(value)) {
        return value;
    }
    counts.shared = counts.shared || getSideChannel();
    if (repeated) {
        if (!counts.shared.has(value)) {
            counts.shared.set(value, 'repeated');
        }
        return value;
    }
    var queue = [value];
    for (var q = 0; q < queue.length; ++q) {
        var item = queue[q];
        if (counts.shared.get(item) !== true) {
            counts.shared.set(item, true);
            var keys = Object.keys(item);
            for (var i = 0; i < keys.length; ++i) {
                if (isPlainContainer(item[keys[i]])) {
                    queue[queue.length] = item[keys[i]];
                }
            }
        }
    }
    return value;
};

// the container that stands for a shared one in the result: a container the caller supplied is copied, so it can be changed;
// any other is this parse's merged copy of it, or the container itself
var resultFor = function resultFor(value, counts) {
    // eslint-disable-next-line no-use-before-define
    return counts.shared.get(value) === true ? ownTarget(value, counts) : copyOf(value, counts);
};

// this parse's copy of a shared container, once something has changed it, or the container itself
var copyOf = function copyOf(value, counts) {
    var copy = counts && counts.copies ? counts.copies.get(value) : void undefined;
    return typeof copy === 'undefined' ? value : copy;
};

// a shared container gets one copy per parse, which every later change and every reference to it in the result reach,
// so the result looks as if the container had been changed in place, but nothing the parse reads from the original changes.
// `fresh` asks for a new copy of the original instead
var ownTarget = function ownTarget(value, counts, fresh) {
    if (!counts || !counts.shared || !value || typeof value !== 'object' || !counts.shared.has(value)) {
        return value;
    }
    var repeated = counts.shared.get(value) !== true;
    if (!fresh && counts.copies && counts.copies.has(value)) {
        return counts.copies.get(value);
    }
    var copy;
    if (isArray(value)) {
        copy = [];
        copy.length = value.length;
        if (isConcatSpreadable && has.call(value, isConcatSpreadable)) {
            copy[isConcatSpreadable] = value[isConcatSpreadable];
        }
    } else {
        copy = getPrototypeOf(value) === null ? { __proto__: null } : {};
    }
    var keys = Object.keys(value);
    for (var i = 0; i < keys.length; ++i) {
        // the copy and the original now both hold each child, so the children are shared too
        setProperty(copy, keys[i], share(value[keys[i]], counts, repeated));
    }
    if (overflowChannel.has(value)) {
        overflowChannel.set(copy, overflowChannel.get(value));
    }
    if (conflictChannel.has(value)) {
        conflictChannel.set(copy, conflictChannel.get(value));
    }
    if (namedOverflowChannel.has(value)) {
        namedOverflowChannel.set(copy, true);
    }
    if (!fresh) {
        counts.copies = counts.copies || getSideChannel();
        counts.copies.set(value, copy);
    }
    return copy;
};

var isPlainObjectNode = function isPlainObjectNode(value) {
    return isPlainContainer(value) && !isArray(value) && !isOverflow(value);
};

var hasBracketConflict = function hasBracketConflict(target, source) {
    var keys = Object.keys(source);
    for (var i = 0; i < keys.length; i += 1) {
        var key = keys[i];
        if (has.call(target, key)) {
            var tv = target[key];
            var sv = source[key];
            if (isPlainObjectNode(tv) && isPlainObjectNode(sv)) {
                if (hasBracketConflict(tv, sv)) {
                    return true;
                }
            } else if (!(isArray(sv) && (isArray(tv) || isOverflow(tv)))) {
                return true;
            }
        }
    }
    return false;
};

// an overflow object stands for an array past `arrayLimit`, so an array (or overflow) merges into it the way an array merges into an array:
// a free index takes the value, two objects at the same index merge, and any other value at a taken index is appended after the highest one
var mergeIntoOverflow = function mergeIntoOverflow(merge, target, source, options, merging, counts) {
    if (isBracketArray(source)) {
        var maxIdx = getMaxIndex(target);
        var lastItem = target[maxIdx];
        var bracketItem = source[0];
        if (
            isPlainObjectNode(lastItem)
            && isPlainObjectNode(bracketItem)
            && !hasBracketConflict(lastItem, bracketItem)
        ) {
            setProperty(target, maxIdx, merge(lastItem, bracketItem, options, merging, counts));
        } else {
            var nextIdx = maxIdx + 1;
            target[nextIdx] = bracketItem;
            setMaxIndex(target, nextIdx);
        }
        return target;
    }
    var keys = Object.keys(source);
    for (var i = 0; i < keys.length; i++) {
        var key = keys[i];
        var item = source[key];
        if (has.call(target, key)) {
            var targetItem = target[key];
            if (targetItem && typeof targetItem === 'object' && item && typeof item === 'object') {
                setProperty(target, key, merge(targetItem, item, options, merging, counts));
            } else {
                var next = getMaxIndex(target) + 1;
                target[next] = item;
                setMaxIndex(target, next);
            }
        } else {
            setProperty(target, key, item);
            if (!isIndexKey(key)) {
                markNamedOverflow(target);
            } else if (parseInt(key, 10) > getMaxIndex(target)) {
                setMaxIndex(target, parseInt(key, 10));
            }
        }
    }
    return target;
};

// an array, or an overflow object that stands for one, merged into another is merged as an array (see `mergeIntoOverflow`),
// so this returns the overflow object to merge into, converting an array target, or nothing when the pair is not two arrays
var arrayLikeOverflowTarget = function arrayLikeOverflowTarget(target, source, options) {
    if (!isArray(source)) {
        if (!isOverflow(source) || isConflict(target)) {
            return void undefined;
        }
        if (isArray(target)) {
            return markOverflow(arrayToObject(target, options), target.length - 1);
        }
    }
    return isOverflow(target) && !namedOverflowChannel.has(target) ? target : void undefined;
};

// cyclic object input can bring the same pair back while it is still being merged, so that pair is skipped
var mergeOnce = function mergeOnce(merge, target, source, options, merging, counts) {
    var inProgress = merging.get(target) || [];
    for (var i = 0; i < inProgress.length; i++) {
        if (inProgress[i] === source) {
            return target;
        }
    }
    inProgress[inProgress.length] = source;
    merging.set(target, inProgress);
    var merged = merge(target, source, options, merging, counts, true);
    inProgress.length -= 1;
    return merged;
};

var mergeArray = function mergeArray(merge, target, source, options, merging, counts) {
    if (isBracketArray(source) && has.call(source, 0) && isPlainObjectNode(source[0])) {
        var lastIndex = target.length - 1;
        var bracketItem = source[0];
        var lastItem = lastIndex >= 0 ? target[lastIndex] : void undefined;
        if (isPlainObjectNode(lastItem) && !hasBracketConflict(lastItem, bracketItem)) {
            target[lastIndex] = merge(lastItem, bracketItem, options, merging, counts);
        } else {
            setElement(target, target.length, bracketItem, counts);
        }
        return;
    }
    Object.keys(source).forEach(function (i) {
        var item = source[i];
        if (has.call(target, i)) {
            var targetItem = target[i];
            if (targetItem && typeof targetItem === 'object' && item && typeof item === 'object') {
                target[i] = merge(targetItem, item, options, merging, counts);
            } else {
                setElement(target, target.length, item, counts);
            }
        } else {
            setElement(target, i, item, counts);
        }
    });
};

/* eslint no-param-reassign: 0 */
var merge = function merge(target, source, options, merging, counts, entered) {
    if (typeof source === 'undefined') {
        return target;
    }
    target = counts && counts.shared ? ownTarget(target, counts) : target;

    // `null`, like `''`, `0`, and `false`, is a value to merge, not the absence of one
    if (source === null || (typeof source !== 'object' && typeof source !== 'function') || isOpaqueObject(source)) {
        if (isArray(target)) {
            var nextIndex = target.length;
            if (options && typeof options.arrayLimit === 'number' && target.length >= options.arrayLimit && countElements(target, counts) >= options.arrayLimit) {
                if (options.throwOnLimitExceeded) {
                    throw new RangeError('Array limit exceeded. Only ' + options.arrayLimit + ' element' + (options.arrayLimit === 1 ? '' : 's') + ' allowed in an array.');
                }
                return markOverflow(arrayToObject(target.concat(source), options), nextIndex);
            }
            setElement(target, nextIndex, source, counts);
        } else if (target && typeof target === 'object' && !isOpaqueObject(target)) {
            if (isOverflow(target)) {
                // Add at next numeric index for overflow objects
                var newIndex = getMaxIndex(target) + 1;
                target[newIndex] = source;
                setMaxIndex(target, newIndex);
            } else if (options && options.strictMerge && isConflict(target)) {
                var nextConflict = getConflictIndex(target) + 1;
                if (
                    options.throwOnLimitExceeded
                    && typeof options.arrayLimit === 'number'
                    && nextConflict >= options.arrayLimit
                ) {
                    throw new RangeError('Array limit exceeded. Only ' + options.arrayLimit + ' element' + (options.arrayLimit === 1 ? '' : 's') + ' allowed in an array.');
                }
                target[nextConflict] = source;
                markConflict(target, nextConflict);
            } else if (options && options.strictMerge) {
                var conflict = limitedPair(target, source, options);
                return isArray(conflict) ? markConflict(conflict, 1) : conflict;
            } else if (isOpaqueObject(source)) {
                return limitedPair(target, source, options);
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
            return limitedPair(target, source, options);
        }

        return target;
    }

    if (!target || typeof target !== 'object' || isOpaqueObject(target)) {
        if (isOverflow(source)) {
            // the target goes at 0; a source that already holds 0 is an appended list and shifts by 1,
            // but one without 0 (like `a[20]` past `arrayLimit`) keeps the indices it was given
            var shift = has.call(source, 0) ? 1 : 0;
            var sourceKeys = Object.keys(source);
            var result = options && options.plainObjects
                ? { __proto__: null, 0: target }
                : { 0: target };
            for (var m = 0; m < sourceKeys.length; m++) {
                var oldKey = parseInt(sourceKeys[m], 10);
                result[oldKey + shift] = source[sourceKeys[m]];
            }
            return markOverflow(result, getMaxIndex(source) + shift);
        }
        var combined = [target].concat(source);
        if (options && typeof options.arrayLimit === 'number' && countElements(combined, counts) > options.arrayLimit) {
            if (options.throwOnLimitExceeded) {
                throw new RangeError('Array limit exceeded. Only ' + options.arrayLimit + ' element' + (options.arrayLimit === 1 ? '' : 's') + ' allowed in an array.');
            }
            return markOverflow(arrayToObject(combined, options), combined.length - 1);
        }
        if (options && options.strictMerge && !isArray(source)) {
            markConflict(combined, combined.length - 1);
        }
        return combined;
    }

    if (merging && !entered) {
        return mergeOnce(merge, target, source, options, merging, counts);
    }

    var overflowTarget = arrayLikeOverflowTarget(target, source, options);
    if (overflowTarget) {
        return mergeIntoOverflow(merge, overflowTarget, source, options, merging, counts);
    }

    var mergeTarget = isArray(target) && !isArray(source) ? arrayToObject(target, options) : target;
    if (mergeTarget !== target && isConflict(target)) {
        // the array may have grown past its last conflict, so continue after its last index
        markConflict(mergeTarget, target.length - 1);
    }

    if (isArray(target) && isArray(source)) {
        mergeArray(merge, target, source, options, merging, counts);
        if (options && typeof options.arrayLimit === 'number' && target.length > options.arrayLimit && countElements(target, counts) > options.arrayLimit) {
            if (options.throwOnLimitExceeded) {
                throw new RangeError('Array limit exceeded. Only ' + options.arrayLimit + ' element' + (options.arrayLimit === 1 ? '' : 's') + ' allowed in an array.');
            }
            return markOverflow(arrayToObject(target, options), target.length - 1);
        }
        return target;
    }

    return Object.keys(source).reduce(function (acc, key) {
        var value = source[key];

        if (has.call(acc, key)) {
            setProperty(acc, key, merge(acc[key], value, options, merging, counts));
        } else {
            setProperty(acc, key, value);
        }

        if (isOverflow(source) && !isOverflow(acc)) {
            markOverflow(acc, maxNumericIndex(acc, getMaxIndex(source)));
        }
        if (isOverflow(acc)) {
            markNamedOverflow(acc);
            if (isIndexKey(key) && parseInt(key, 10) > getMaxIndex(acc)) {
                setMaxIndex(acc, parseInt(key, 10));
            }
        }
        if (isConflict(acc)) {
            var conflictKey = parseInt(key, 10);
            if (String(conflictKey) === key && conflictKey > getConflictIndex(acc)) {
                markConflict(acc, conflictKey);
            }
        }

        return acc;
    }, mergeTarget);
};

var assign = function assignSingleSource(target, source) {
    return Object.keys(source).reduce(function (acc, key) {
        setProperty(acc, key, source[key]);
        return acc;
    }, target);
};

var decode = function (str, defaultDecoder, charset, type, format) {
    // RFC 3986 gives `+` no special meaning, so it stays a literal `+`
    var plus = format === formats.RFC3986 ? '+' : ' ';

    // With no `%` there is no escape to expand, in either charset: `unescape` has
    // nothing to match, and `decodeURIComponent` is the identity on such a string
    // (and cannot throw). So only `+` -> ' ' remains, and often not even that.
    if (typeof str === 'string' && str.indexOf('%') === -1) {
        return plus === '+' || str.indexOf('+') === -1 ? str : str.replace(/\+/g, ' ');
    }

    var strWithoutPlus = str.replace(/\+/g, plus);
    if (charset === 'iso-8859-1') {
        // unescape never throws, no try...catch needed:
        return strWithoutPlus.replace(/%[0-9a-f]{2}/gi, unescape);
    }
    // utf-8
    try {
        return decodeURIComponent(strWithoutPlus);
    } catch (e) {
        return strWithoutPlus;
    }
};

var hasToPrimitive = typeof Symbol === 'function' && typeof Symbol.toPrimitive === 'symbol';
var arrayJoin = Array.prototype.join;
var arrayToString = Array.prototype.toString;

// an object with no callable toString (eg, from JSON, or null-prototype) would make String() or join() throw,
// so it becomes its primitive valueOf or else Object.prototype.toString; arrays are walked like join walks them,
// copied only once an element changes, with an array already being joined becoming '' as engines do for cycles
var toCoercible = function toCoercible(value, joining) {
    if (typeof value === 'symbol') {
        return Symbol.prototype.toString.call(value);
    }
    if (!value || (typeof value !== 'object' && typeof value !== 'function')) {
        return value;
    }
    if (hasToPrimitive && value[Symbol.toPrimitive] != null) {
        return value;
    }
    if (isArray(value) && value.toString === arrayToString && value.join === arrayJoin) {
        var ancestors = joining || getSideChannel();
        if (ancestors.has(value)) {
            return '';
        }
        ancestors.set(value, true);
        var copy;
        for (var i = 0; i < value.length; i += 1) {
            var item = value[i];
            var coerced = toCoercible(item, ancestors);
            if (!copy && coerced !== item) {
                copy = [];
                for (var j = 0; j < i; j += 1) {
                    copy[j] = value[j];
                }
            }
            if (copy) {
                copy[i] = coerced;
            }
        }
        ancestors['delete'](value);
        return copy || value;
    }
    if (typeof value.toString === 'function') {
        return value;
    }
    var valueOf = value.valueOf;
    if (typeof valueOf === 'function') {
        var primitive = valueOf.call(value);
        if (!primitive || (typeof primitive !== 'object' && typeof primitive !== 'function')) {
            return String(primitive);
        }
    }
    return objectToString.call(value);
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
        string = String(toCoercible(str));
    }

    if (charset === 'iso-8859-1') {
        // `escape` leaves `+` untouched, but a literal `+` is decoded back to a space,
        // so it must be percent-encoded to round-trip (the utf-8 path already does this).
        // `escape` writes each UTF-16 code unit outside latin1 as `%uXXXX`. Browsers write one numeric entity per
        // code point instead, so a surrogate pair becomes a single entity, and a lone surrogate becomes U+FFFD.
        return escape(string).replace(/%u(D[89AB][0-9A-F]{2})%u(D[C-F][0-9A-F]{2})|%u([0-9A-F]{4})/gi, function ($0, high, low, unit) {
            var codePoint;
            if (high) {
                codePoint = 0x10000 + ((parseInt(high, 16) - 0xD800) << 10) + (parseInt(low, 16) - 0xDC00);
            } else {
                codePoint = parseInt(unit, 16);
                if (codePoint >= 0xD800 && codePoint <= 0xDFFF) {
                    codePoint = 0xFFFD;
                }
            }
            return '%26%23' + codePoint + '%3B';
        }).replace(/\+/g, '%2B');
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
                || (c === 0x7E && format !== formats.WHATWG) // ~
                || (c >= 0x30 && c <= 0x39) // 0-9
                || (c >= 0x41 && c <= 0x5A) // a-z
                || (c >= 0x61 && c <= 0x7A) // A-Z
                || (format === formats.RFC1738 && (c === 0x28 || c === 0x29)) // ( )
                || (format === formats.WHATWG && c === 0x2A) // *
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

// `compact` puts this parse's copy of each shared container in its place; with `allowSparse` nothing is compacted, so do that here
var useOwnCopies = function useOwnCopies(value, counts) {
    if (!counts.shared) {
        return value;
    }
    var seen = getSideChannel();
    var queue = [value];
    for (var q = 0; q < queue.length; ++q) {
        var keys = Object.keys(queue[q]);
        for (var i = 0; i < keys.length; ++i) {
            var child = queue[q][keys[i]];
            if (isPlainContainer(child)) {
                var own = resultFor(child, counts);
                if (own !== child) {
                    setProperty(queue[q], keys[i], own);
                }
                if (!seen.has(own)) {
                    seen.set(own, true);
                    queue[queue.length] = own;
                }
            }
        }
    }
    return value;
};

var compact = function compact(value, counts) {
    // an array reached from more than one place gets one compacted copy, so every reference to it, including its own
    // cycles, ends up on that copy; building a copy rather than closing the holes in place leaves arrays the caller
    // supplied (an `emptyValue`, a `decoder` result) untouched
    var targets = getSideChannel();
    var queue = [{ source: value, target: value }];
    // a slot can belong to a frozen object the caller supplied, so write no slot until every copy is filled
    var writes = [];

    for (var i = 0; i < queue.length; ++i) {
        var source = queue[i].source;
        var target = queue[i].target;
        var j;

        if (target === source) {
            var keys = Object.keys(source);
            for (j = 0; j < keys.length; ++j) {
                var val = source[keys[j]];
                var mapped = compactTarget(val, value, targets, queue, counts);
                if (mapped !== val) {
                    writes[writes.length] = {
                        key: keys[j],
                        obj: source,
                        value: mapped
                    };
                }
            }
        } else {
            var indices = arrayIndices(source);
            for (j = 0; j < indices.length; ++j) {
                var element = source[indices[j]];
                if (typeof element !== 'undefined') {
                    target[target.length] = compactTarget(element, value, targets, queue, counts);
                }
            }
        }
    }

    for (var w = 0; w < writes.length; ++w) {
        writes[w].obj[writes[w].key] = writes[w].value;
    }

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

// an overflow object stands for an array past `arrayLimit`, so append its values the way `concat` spreads an array
var appendOverflow = function appendOverflow(target, offset, source) {
    var keys = Object.keys(source);
    for (var i = 0; i < keys.length; ++i) {
        target[offset + parseInt(keys[i], 10)] = source[keys[i]];
    }
    return markOverflow(target, offset + getMaxIndex(source));
};

var combine = function combine(a, b, arrayLimit, plainObjects, throwOnLimitExceeded) {
    // If 'a' is already an overflow object, add to it
    if (isOverflow(a)) {
        if (throwOnLimitExceeded) {
            throw new RangeError('Array limit exceeded. Only ' + arrayLimit + ' element' + (arrayLimit === 1 ? '' : 's') + ' allowed in an array.');
        }
        if (isOverflow(b)) {
            return appendOverflow(a, getMaxIndex(a) + 1, b);
        }
        // spread `b` one level, matching the `[].concat(a, b)` used below, so a
        // collection appended to an already-overflowed object is flattened
        // rather than nested under a single index
        var bValues = isArray(b) ? b : [b];
        var newIndex = getMaxIndex(a);
        for (var i = 0; i < bValues.length; ++i) {
            newIndex += 1;
            a[newIndex] = bValues[i];
        }
        setMaxIndex(a, newIndex);
        return a;
    }

    if (isOverflow(b)) {
        var head = [].concat(a);
        return appendOverflow(arrayToObject(head, { plainObjects: plainObjects }), head.length, b);
    }

    // `concat` is slow, and two primitives leave it nothing to spread
    var result = isPrimitive(a) && isPrimitive(b) ? [a, b] : [].concat(a, b);
    if (result.length > arrayLimit) {
        if (throwOnLimitExceeded) {
            throw new RangeError('Array limit exceeded. Only ' + arrayLimit + ' element' + (arrayLimit === 1 ? '' : 's') + ' allowed in an array.');
        }
        return markOverflow(arrayToObject(result, { plainObjects: plainObjects }), result.length - 1);
    }
    return result;
};

var maybeMap = function maybeMap(val, fn) {
    if (isArray(val)) {
        var mapped = [];
        for (var i = 0; i < val.length; i += 1) {
            mapped[mapped.length] = fn(val[i]);
        }
        return mapped;
    }
    return fn(val);
};

module.exports = {
    arrayToObject: arrayToObject,
    assign: assign,
    combine: combine,
    compact: compact,
    decode: decode,
    encode: encode,
    isBuffer: isBuffer,
    isOverflow: isOverflow,
    isPlainContainer: isPlainContainer,
    isPrimitive: isPrimitive,
    isRegExp: isRegExp,
    markBracketArray: markBracketArray,
    markOverflow: markOverflow,
    maybeMap: maybeMap,
    merge: merge,
    ownTarget: ownTarget,
    setProperty: setProperty,
    share: share,
    toCoercible: toCoercible,
    useOwnCopies: useOwnCopies
};
