'use strict';

var getSideChannel = require('side-channel');
var formats = require('./formats');
var utils = require('./utils');

var has = Object.prototype.hasOwnProperty;
var isArray = Array.isArray;
var getPrototypeOf = Object.getPrototypeOf;
var fromCharCode = String.fromCharCode;

var emptyCopyOf = function emptyCopyOf(value, options) {
    if (isArray(value)) {
        var arr = [];
        arr.length = value.length;
        return arr;
    }
    return options.plainObjects || getPrototypeOf(value) === null ? { __proto__: null } : {};
};

// `merge` and `compact` modify the containers they are given, so copy the caller's arrays and plain objects first
var copyInput = function copyInput(input, options, counts) {
    var copies = getSideChannel();
    var result = {};
    var queue = [{ source: input, target: result }];

    for (var i = 0; i < queue.length; ++i) {
        var source = queue[i].source;
        var target = queue[i].target;
        var keys = Object.keys(source);
        for (var j = 0; j < keys.length; ++j) {
            var value = source[keys[j]];
            // `target[key] =` would invoke the `__proto__` setter. `setProperty` stores that key as data.
            if (utils.isPlainContainer(value)) {
                if (copies.has(value)) {
                    // reached from more than one place, so a merge into it reads from this copy as it was, not from its own merged result
                    utils.share(copies.get(value), counts, true);
                } else {
                    var copy = emptyCopyOf(value, options);
                    copies.set(value, copy);
                    queue[queue.length] = { source: value, target: copy };
                }
                utils.setProperty(target, keys[j], copies.get(value));
            } else {
                utils.setProperty(target, keys[j], value);
            }
        }
    }

    return result;
};

var defaults = {
    allowDots: false,
    allowEmptyArrays: false,
    allowEmptyKeys: false,
    allowPrototypes: false,
    allowSparse: false,
    arrayLimit: 20,
    charset: 'utf-8',
    charsetSentinel: false,
    comma: false,
    decodeBracketsInKeys: false,
    decodeDotInKeys: false,
    decoder: utils.decode,
    delimiter: '&',
    depth: 5,
    duplicates: 'combine',
    emptyValue: null,
    ignoreQueryPrefix: false,
    interpretNumericEntities: false,
    parameterLimit: 1000,
    parseArrays: true,
    plainObjects: false,
    strictDepth: false,
    strictEmptyHandling: false,
    strictMerge: true,
    strictNullHandling: false,
    throwOnLimitExceeded: false
};

var interpretNumericEntities = function (str) {
    var skipLowSurrogate = false;
    return str.replace(/&#(\d+);(?=(?:&#(\d+);)?)/g, function ($0, numberStr, nextStr) {
        if (skipLowSurrogate) {
            skipLowSurrogate = false;
            return '';
        }
        var c = parseInt(numberStr, 10);
        if (c > 0x10FFFF) {
            // not a code point; `fromCharCode` would keep only the low 16 bits (`&#1114172;` -> `<`), so emit U+FFFD as HTML does
            return '\uFFFD';
        }
        if (c > 0xFFFF) {
            // `String.fromCodePoint` is not available in every supported engine, so build the surrogate pair by hand
            c -= 0x10000;
            return fromCharCode(0xD800 | (c >> 10), 0xDC00 | (c & 0x3FF));
        }
        if (c >= 0xD800 && c <= 0xDFFF) {
            var next = nextStr ? parseInt(nextStr, 10) : 0;
            if (c <= 0xDBFF && next >= 0xDC00 && next <= 0xDFFF) {
                // older iso-8859-1 `stringify` output wrote an astral character as two surrogate-half entities
                skipLowSurrogate = true;
                return fromCharCode(c, next);
            }
            // a lone surrogate half is not a character, so emit U+FFFD as HTML does
            return '�';
        }
        return fromCharCode(c);
    });
};

var parseArrayValue = function (val, options, currentArrayLength) {
    if (val && typeof val === 'string' && options.comma && val.indexOf(',') > -1) {
        if (options.throwOnLimitExceeded) {
            var commaCount = 0;
            var commaIndex = val.indexOf(',');
            while (commaIndex > -1) {
                commaCount += 1;
                if (commaCount >= options.arrayLimit) {
                    throw new RangeError('Array limit exceeded. Only ' + options.arrayLimit + ' element' + (options.arrayLimit === 1 ? '' : 's') + ' allowed in an array.');
                }
                commaIndex = val.indexOf(',', commaIndex + 1);
            }
        }
        return val.split(',');
    }

    if (
        options.throwOnLimitExceeded
        && currentArrayLength >= options.arrayLimit
        && currentArrayLength > 0
    ) {
        throw new RangeError('Array limit exceeded. Only ' + options.arrayLimit + ' element' + (options.arrayLimit === 1 ? '' : 's') + ' allowed in an array.');
    }

    return val;
};

// `utils.combine` copies its first argument, so folding every duplicate of a key through it is quadratic.
// `own` means `existing` is the array it returned for this key earlier in this parse, which nothing else references.
var combineDuplicate = function combineDuplicate(existing, val, own, options, counts) {
    var values = isArray(val) ? val : [val];
    if (own && isArray(existing) && !utils.isOverflow(val) && existing.length + values.length <= options.arrayLimit) {
        var offset = existing.length;
        for (var i = 0; i < values.length; ++i) {
            if (has.call(values, i)) {
                existing[offset + i] = values[i]; // eslint-disable-line no-param-reassign
            }
        }
        existing.length = offset + values.length; // eslint-disable-line no-param-reassign
        return existing;
    }
    // `combine` appends to an overflow object in place, and the log `foldBracketSpellings` replays holds the original, so use a new copy
    var target = counts.shared && utils.isOverflow(existing) ? utils.ownTarget(existing, counts, true) : existing;
    return utils.combine(target, val, options.arrayLimit, options.plainObjects, options.throwOnLimitExceeded);
};

// This is what browsers will submit when the ✓ character occurs in an
// application/x-www-form-urlencoded body and the encoding of the page containing
// the form is iso-8859-1, or when the submitted form has an accept-charset
// attribute of iso-8859-1. Presumably also with other charsets that do not contain
// the ✓ character, such as us-ascii.
var isoSentinel = 'utf8=%26%2310003%3b'; // encodeURIComponent('&#10003;'), lowercased

// These are the percent-encoded utf-8 octets representing a checkmark, indicating that the request actually is utf-8 encoded.
var charsetSentinel = 'utf8=%e2%9c%93'; // encodeURIComponent('✓'), lowercased

// Behaves like `key.replace(/\.([^.[]+)/g, '[$1]')`, but only rewrites a dot
// that sits at bracket depth 0. A literal dot already inside a `[...]` segment
// is left untouched instead of corrupting the key (e.g. "outer[a.b]"). (#617)
var topLevelDotsToBrackets = function topLevelDotsToBrackets(key) {
    var result = '';
    var depth = 0;
    for (var i = 0; i < key.length; i += 1) {
        var cu = key.charCodeAt(i);
        if (cu === 0x5B) { // '['
            depth += 1;
            result += '[';
        } else if (cu === 0x5D) { // ']'
            if (depth > 0) {
                depth -= 1;
            }
            result += ']';
        } else if (
            cu === 0x2E // '.'
            && depth === 0
            && i + 1 < key.length
            && key.charCodeAt(i + 1) !== 0x2E // not another '.'
            && key.charCodeAt(i + 1) !== 0x5B // not '['
        ) {
            var start = i + 1;
            var j = start;
            while (j < key.length && key.charCodeAt(j) !== 0x2E && key.charCodeAt(j) !== 0x5B) {
                j += 1;
            }
            result += '[' + key.slice(start, j) + ']';
            i = j - 1;
        } else {
            result += key.charAt(i);
        }
    }
    return result;
};

// `parameterLimit` counts parameters, and the parser ignores empty segments, so a leading, trailing or
// repeated delimiter must not take a slot: the native split is used until an empty segment shows that it may have
var splitParameters = function splitParameters(str, delimiter, limit) {
    var parts = str.split(delimiter, limit);
    if (parts.indexOf('') === -1) {
        return parts;
    }

    // an empty segment may have taken a slot from a parameter, so split again, dropping them as they are found
    parts = [];
    var length = str.length;
    var index = 0;
    var max = typeof limit === 'undefined' ? Infinity : limit;
    var isString = typeof delimiter === 'string';
    var matcher = null;
    if (!isString) {
        // `exec` needs a global regex, and a sticky delimiter would anchor at `lastIndex` instead of searching from it
        var flags = 'g';
        if (delimiter.ignoreCase) {
            flags += 'i';
        }
        if (delimiter.multiline) {
            flags += 'm';
        }
        if (delimiter.unicodeSets) {
            // `v` and `u` are mutually exclusive, and `v` changes how classes parse
            flags += 'v';
        } else if (delimiter.unicode) {
            flags += 'u';
        }
        if (delimiter.dotAll) {
            flags += 's';
        }
        matcher = new RegExp(delimiter.source, flags);
    }

    while (index !== -1 && index <= length && parts.length < max) {
        var end = length;
        var width = 0;
        if (isString) {
            var found = str.indexOf(delimiter, index);
            if (found !== -1) {
                end = found;
                width = delimiter.length;
            }
        } else {
            matcher.lastIndex = index;
            var match = matcher.exec(str);
            if (match) {
                if (match[0] === '') {
                    // a delimiter that matches nothing produces no empty segment, so the native split already counts parameters correctly
                    return str.split(delimiter, limit);
                }
                end = match.index;
                width = match[0].length;
            }
        }

        if (end > index) {
            parts[parts.length] = str.slice(index, end);
        }
        index = width === 0 ? -1 : end + width;
    }

    return parts;
};

// assigned below, after `splitKeyIntoSegments`, which it uses
var foldBracketSpellings;

var parseValues = function parseQueryStringValues(str, options, counts) {
    var obj = { __proto__: null };
    var combined = { __proto__: null };
    var log = options.duplicates === 'combine' && options.parseArrays ? [] : null;
    var hasBracketKey = false;
    var hasPair = false;

    var cleanStr = options.ignoreQueryPrefix ? str.replace(/^\?/, '') : str;
    var rawStr = cleanStr;
    cleanStr = cleanStr.replace(/%5B/gi, '[').replace(/%5D/gi, ']');

    var limit = options.parameterLimit === Infinity ? void undefined : options.parameterLimit;
    var splitLimit = options.throwOnLimitExceeded && typeof limit !== 'undefined' ? limit + 1 : limit;
    var parts = splitParameters(cleanStr, options.delimiter, splitLimit);

    // only a literal `]=` still ends the key after the first `=`; splitting the raw string is deferred to the rare part that needs it
    var rawParts;
    var hasLiteralBracketEquals = function (index) {
        if (!rawParts) {
            rawParts = splitParameters(rawStr, options.delimiter, splitLimit);
        }
        return rawParts.length !== parts.length || rawParts[index].indexOf(']=') !== -1;
    };

    if (options.throwOnLimitExceeded && typeof limit !== 'undefined' && parts.length > limit) {
        throw new RangeError('Parameter limit exceeded. Only ' + limit + ' parameter' + (limit === 1 ? '' : 's') + ' allowed.');
    }

    var skipIndex = -1; // Keep track of where the utf8 sentinel was found
    var i;

    var charset = options.charset;
    if (options.charsetSentinel) {
        for (i = 0; i < parts.length; ++i) {
            if (parts[i].indexOf('utf8=') === 0) {
                // percent escapes are case-insensitive, so the sentinel matches in either hex case
                var sentinel = parts[i].toLowerCase();
                if (sentinel === charsetSentinel) {
                    charset = 'utf-8';
                } else if (sentinel === isoSentinel) {
                    charset = 'iso-8859-1';
                }
                skipIndex = i;
                i = parts.length; // The eslint settings do not allow break;
            }
        }
    }

    for (i = 0; i < parts.length; ++i) {
        if (i === skipIndex) {
            continue;
        }
        var part = parts[i];

        // `]=` lets a bracket group contain `=` (`a[>=]=23`), but only a group that opens before the first `=`
        var equalsPos = part.indexOf('=');
        var bracketEqualsPos = part.indexOf(']=');
        var pos = bracketEqualsPos === -1
            || bracketEqualsPos + 1 === equalsPos
            || (part.lastIndexOf('[', equalsPos) === -1 && !hasLiteralBracketEquals(i))
            ? equalsPos
            : bracketEqualsPos + 1;

        // `[]` belongs to the key, so look for it at the split point, not anywhere in the part
        var keyEnd = pos === -1 ? part.length : pos;
        var isEmptyBracketKey = keyEnd > 1 && part.slice(keyEnd - 2, keyEnd) === '[]';

        var key;
        var val;
        if (pos === -1) {
            key = options.decoder(part, defaults.decoder, charset, 'key', options.format);
            if (key === '' || key === null) {
                continue;
            }
            val = options.strictEmptyHandling ? utils.share(options.emptyValue, counts) : '';
        } else {
            key = options.decoder(part.slice(0, pos), defaults.decoder, charset, 'key', options.format);

            if (key === null) {
                continue;
            }
        }

        // these escapes are decoded case-insensitively later, so give each one a single spelling for `duplicates`
        if (typeof key === 'string' && options.decodeDotInKeys) {
            key = key.replace(/%2e/g, '%2E');
        }
        if (typeof key === 'string' && options.decodeBracketsInKeys) {
            key = key.replace(/%5b/g, '%5B').replace(/%5d/g, '%5D');
        }

        if (pos !== -1) {
            val = utils.maybeMap(
                parseArrayValue(
                    part.slice(pos + 1),
                    options,
                    isArray(obj[key]) && (options.duplicates === 'combine' || isEmptyBracketKey) ? obj[key].length : 0
                ),
                function (encodedVal) {
                    var decoded = options.decoder(encodedVal, defaults.decoder, charset, 'value', options.format);
                    return decoded && typeof decoded === 'object' ? utils.share(decoded, counts) : decoded;
                }
            );
        }

        if (val && options.interpretNumericEntities && charset === 'iso-8859-1') {
            val = utils.maybeMap(val, function (value) {
                return value ? interpretNumericEntities(String(value)) : value;
            });
        }

        if (isEmptyBracketKey) {
            val = isArray(val) ? [val] : val;
        }

        // logged before the overflow object below exists, since a later duplicate grows that object in place
        if (log) {
            log[log.length] = key;
            log[log.length] = val;
        }

        if (options.comma && isArray(val) && val.length > options.arrayLimit) {
            val = utils.combine([], val, options.arrayLimit, options.plainObjects, options.throwOnLimitExceeded);
        }

        var existing = has.call(obj, key);
        if (log && !existing && !hasPair && typeof key !== 'symbol') {
            if (typeof key === 'string' && key.charCodeAt(key.length - 1) === 0x5D && key.charCodeAt(key.length - 2) === 0x5B) { // ends in '[]'
                hasBracketKey = true;
                hasPair = has.call(obj, key.slice(0, -2));
            } else if (hasBracketKey) {
                hasPair = has.call(obj, key + '[]');
            }
        }
        if (existing && (options.duplicates === 'combine' || isEmptyBracketKey)) {
            obj[key] = combineDuplicate(obj[key], val, obj[key] === combined[key], options, counts);
            combined[key] = obj[key];
        } else if (!existing || options.duplicates === 'last') {
            obj[key] = val;
        }
    }

    if (hasPair) {
        foldBracketSpellings(obj, log, options, counts);
    }

    return obj;
};

var bracketUnescapes = {
    '%5B': '[',
    '%5D': ']',
    '%25': '%'
};
var unescapeBracket = function unescapeBracket(escape) {
    return bracketUnescapes[escape.toUpperCase()];
};

var stripWrappingBrackets = function stripWrappingBrackets(key) {
    return key.charAt(0) === '[' && key.charAt(key.length - 1) === ']' ? key.slice(1, -1) : key;
};

var parseObject = function (chain, val, options, valuesParsed) {
    var currentArrayLength = 0;
    if (chain.length > 0 && chain[chain.length - 1] === '[]') {
        var parentKey = chain.slice(0, -1).join('');
        currentArrayLength = Array.isArray(val) && val[parentKey] ? val[parentKey].length : 0;
    }

    var leaf = valuesParsed ? val : parseArrayValue(val, options, currentArrayLength);
    if (leaf !== val && isArray(leaf) && leaf.length > options.arrayLimit) {
        leaf = utils.combine([], leaf, options.arrayLimit, options.plainObjects, options.throwOnLimitExceeded);
    }

    for (var i = chain.length - 1; i >= 0; --i) {
        var obj;
        var root = chain[i];

        if (root === '[]' && options.parseArrays) {
            if (utils.isOverflow(leaf)) {
                // leaf is already an overflow object, preserve it
                obj = leaf;
            } else {
                obj = options.allowEmptyArrays && (leaf === '' || (options.strictEmptyHandling && leaf === options.emptyValue))
                    ? []
                    // `utils.combine([], leaf)` without its slow `concat`, when there is nothing to spread and no limit to hit
                    : utils.isPrimitive(leaf) && options.arrayLimit >= 1 ? [leaf] : utils.combine(
                        [],
                        leaf,
                        options.arrayLimit,
                        options.plainObjects,
                        options.throwOnLimitExceeded
                    );
            }
        } else {
            obj = options.plainObjects ? { __proto__: null } : {};
            var cleanRoot = stripWrappingBrackets(root);
            var decodedRoot = options.decodeDotInKeys ? cleanRoot.replace(/%2E/gi, '.') : cleanRoot;
            if (options.decodeBracketsInKeys) {
                decodedRoot = decodedRoot.replace(/%(?:25|5B|5D)/gi, unescapeBracket);
            }
            var index = parseInt(decodedRoot, 10);
            var isValidArrayIndex = !isNaN(index)
                && root !== decodedRoot
                && String(index) === decodedRoot
                && index >= 0
                && options.parseArrays;
            if (!options.parseArrays && decodedRoot === '' && root !== '') {
                obj[0] = leaf;
            } else if (isValidArrayIndex && index < options.arrayLimit) {
                obj = [];
                obj[index] = leaf;
            } else if (isValidArrayIndex && options.throwOnLimitExceeded) {
                throw new RangeError('Array limit exceeded. Only ' + options.arrayLimit + ' element' + (options.arrayLimit === 1 ? '' : 's') + ' allowed in an array.');
            } else if (isValidArrayIndex) {
                obj[index] = leaf;
                utils.markOverflow(obj, index);
            } else if (decodedRoot !== '__proto__') {
                obj[decodedRoot] = leaf;
            }
        }

        leaf = obj;
    }

    return leaf;
};

// Split a key like "a[b][c[]]" into ['a', '[b]', '[c[]]'] while preserving
// qs parse semantics for depth/prototype guards.
var splitKeyIntoSegments = function splitKeyIntoSegments(originalKey, options) {
    var key = options.allowDots ? topLevelDotsToBrackets(originalKey) : originalKey;

    // depth <= 0 keeps the whole key as one segment
    if (options.depth <= 0) {
        // `parseObject` strips one wrapping bracket pair, so guard the key it will store ("[toString]" -> "toString")
        if (!options.plainObjects && has.call(Object.prototype, stripWrappingBrackets(key))) {
            if (!options.allowPrototypes) {
                return;
            }
        }

        return [key];
    }

    var segments = [];

    // parent before the first '[' (may be empty if key starts with '[')
    var first = key.indexOf('[');
    var parent = first >= 0 ? key.slice(0, first) : key;
    if (parent || (options.allowEmptyKeys && parent === '')) {
        if (!options.plainObjects && has.call(Object.prototype, parent)) {
            if (!options.allowPrototypes) {
                return;
            }
        }

        segments[segments.length] = parent;
    }

    var n = key.length;
    var open = first;
    var collected = 0;

    while (open >= 0 && collected < options.depth) {
        var level = 1;
        var i = open + 1;
        var close = -1;

        // balance nested '[' and ']' inside this bracket group using a nesting level counter
        while (i < n && close < 0) {
            var cu = key.charCodeAt(i);
            if (cu === 0x5B) { // '['
                level += 1;
            } else if (cu === 0x5D) { // ']'
                level -= 1;
                if (level === 0) {
                    close = i; // found matching close; loop will exit by condition
                }
            }
            i += 1;
        }

        if (close < 0) {
            // Unterminated group: wrap the raw remainder in one bracket pair so it stays
            // a single literal segment (e.g. "[[]b" -> "[[]b]"); we do not infer missing ']'.
            segments[segments.length] = '[' + key.slice(open) + ']';
            return segments;
        }

        var seg = key.slice(open, close + 1);
        // prototype guard for the content of this group
        var content = seg.slice(1, -1);
        if (!options.plainObjects && has.call(Object.prototype, content) && !options.allowPrototypes) {
            return;
        }

        segments[segments.length] = seg;
        collected += 1;

        // find the next '[' after this balanced group
        open = key.indexOf('[', close + 1);
    }

    if (open >= 0) {
        if (options.strictDepth === true) {
            throw new RangeError('Input depth exceeded depth option of ' + options.depth + ' and strictDepth is true');
        }

        segments[segments.length] = '[' + key.slice(open) + ']';
    }

    return segments;
};

// a key that `parseKeys` would store unchanged at the top level, so it can skip splitting and merging
var isFlatKey = function isFlatKey(key, options) {
    return key !== ''
        && key !== '__proto__'
        && key.indexOf('[') === -1
        && (!options.allowDots || key.indexOf('.') === -1)
        && (!(options.decodeDotInKeys || options.decodeBracketsInKeys) || key.indexOf('%') === -1)
        && (options.plainObjects || options.allowPrototypes || !has.call(Object.prototype, key));
};

var parseKeys = function parseQueryStringKeys(givenKey, val, options, valuesParsed) {
    if (!givenKey && (!options.allowEmptyKeys || givenKey !== '')) {
        return;
    }

    var keys = splitKeyIntoSegments(givenKey, options);

    if (!keys) {
        return;
    }

    return parseObject(keys, val, options, valuesParsed);
};

var normalizeParseOptions = function normalizeParseOptions(opts) {
    if (!opts) {
        return defaults;
    }

    if (typeof opts.allowEmptyArrays !== 'undefined' && typeof opts.allowEmptyArrays !== 'boolean') {
        throw new TypeError('`allowEmptyArrays` option can only be `true` or `false`, when provided');
    }

    if (typeof opts.allowEmptyKeys !== 'undefined' && typeof opts.allowEmptyKeys !== 'boolean') {
        throw new TypeError('`allowEmptyKeys` option can only be `true` or `false`, when provided');
    }

    if (typeof opts.decodeBracketsInKeys !== 'undefined' && typeof opts.decodeBracketsInKeys !== 'boolean') {
        throw new TypeError('`decodeBracketsInKeys` option can only be `true` or `false`, when provided');
    }

    if (typeof opts.decodeDotInKeys !== 'undefined' && typeof opts.decodeDotInKeys !== 'boolean') {
        throw new TypeError('`decodeDotInKeys` option can only be `true` or `false`, when provided');
    }

    if (opts.decoder !== null && typeof opts.decoder !== 'undefined' && typeof opts.decoder !== 'function') {
        throw new TypeError('Decoder has to be a function.');
    }

    if (typeof opts.charset !== 'undefined' && opts.charset !== 'utf-8' && opts.charset !== 'iso-8859-1') {
        throw new TypeError('The charset option must be either utf-8, iso-8859-1, or undefined');
    }

    if (typeof opts.throwOnLimitExceeded !== 'undefined' && typeof opts.throwOnLimitExceeded !== 'boolean') {
        throw new TypeError('`throwOnLimitExceeded` option must be a boolean');
    }

    if (typeof opts.format !== 'undefined' && !has.call(formats.formatters, opts.format)) {
        throw new TypeError('Unknown format option provided.');
    }

    if (typeof opts.strictEmptyHandling !== 'undefined' && typeof opts.strictEmptyHandling !== 'boolean') {
        throw new TypeError('`strictEmptyHandling` option can only be `true` or `false`, when provided');
    }

    var emptyValue = typeof opts.emptyValue === 'undefined' ? defaults.emptyValue : opts.emptyValue;
    if (opts.strictNullHandling === true && emptyValue !== null) {
        throw new TypeError('`strictNullHandling` requires `emptyValue` to be `null`, when provided');
    }

    var charset = typeof opts.charset === 'undefined' ? defaults.charset : opts.charset;

    var duplicates = typeof opts.duplicates === 'undefined' ? defaults.duplicates : opts.duplicates;

    if (duplicates !== 'combine' && duplicates !== 'first' && duplicates !== 'last') {
        throw new TypeError('The duplicates option must be either combine, first, or last');
    }

    var allowDots = typeof opts.allowDots === 'undefined' ? opts.decodeDotInKeys === true ? true : defaults.allowDots : !!opts.allowDots;

    return {
        allowDots: allowDots,
        allowEmptyArrays: typeof opts.allowEmptyArrays === 'boolean' ? !!opts.allowEmptyArrays : defaults.allowEmptyArrays,
        allowEmptyKeys: typeof opts.allowEmptyKeys === 'boolean' ? opts.allowEmptyKeys : defaults.allowEmptyKeys,
        allowPrototypes: typeof opts.allowPrototypes === 'boolean' ? opts.allowPrototypes : defaults.allowPrototypes,
        allowSparse: typeof opts.allowSparse === 'boolean' ? opts.allowSparse : defaults.allowSparse,
        arrayLimit: typeof opts.arrayLimit === 'number' ? opts.arrayLimit : defaults.arrayLimit,
        charset: charset,
        charsetSentinel: typeof opts.charsetSentinel === 'boolean' ? opts.charsetSentinel : defaults.charsetSentinel,
        comma: typeof opts.comma === 'boolean' ? opts.comma : defaults.comma,
        decodeBracketsInKeys: typeof opts.decodeBracketsInKeys === 'boolean' ? opts.decodeBracketsInKeys : defaults.decodeBracketsInKeys,
        decodeDotInKeys: typeof opts.decodeDotInKeys === 'boolean' ? opts.decodeDotInKeys : defaults.decodeDotInKeys,
        decoder: typeof opts.decoder === 'function' ? opts.decoder : defaults.decoder,
        delimiter: typeof opts.delimiter === 'string' || utils.isRegExp(opts.delimiter) ? opts.delimiter : defaults.delimiter,
        // eslint-disable-next-line no-implicit-coercion, no-extra-parens
        depth: (typeof opts.depth === 'number' || opts.depth === false) ? +opts.depth : defaults.depth,
        duplicates: duplicates,
        emptyValue: emptyValue,
        format: opts.format,
        ignoreQueryPrefix: opts.ignoreQueryPrefix === true,
        interpretNumericEntities: typeof opts.interpretNumericEntities === 'boolean' ? opts.interpretNumericEntities : defaults.interpretNumericEntities,
        parameterLimit: typeof opts.parameterLimit === 'number' ? opts.parameterLimit : defaults.parameterLimit,
        parseArrays: opts.parseArrays !== false,
        plainObjects: typeof opts.plainObjects === 'boolean' ? opts.plainObjects : defaults.plainObjects,
        strictDepth: typeof opts.strictDepth === 'boolean' ? !!opts.strictDepth : defaults.strictDepth,
        strictEmptyHandling: opts.strictEmptyHandling === true || opts.strictNullHandling === true,
        strictMerge: typeof opts.strictMerge === 'boolean' ? !!opts.strictMerge : defaults.strictMerge,
        throwOnLimitExceeded: typeof opts.throwOnLimitExceeded === 'boolean' ? opts.throwOnLimitExceeded : false
    };
};

var addToKeyTree = function addToKeyTree(tree, segments) {
    var node = tree;
    for (var i = 0; i < segments.length; ++i) {
        if (!has.call(node.next, segments[i])) {
            node.next[segments[i]] = {
                ends: 0,
                next: { __proto__: null },
                passes: 0
            };
        }
        node = node.next[segments[i]];
        node.passes += 1;
    }
    node.ends += 1;
};

// `a` and `a[]` spell one path, but `parseValues` groups values by the key as written, so a plain
// value between two `[]` values lands last (`a[]=x&a=y&a[]=z` -> [x, z, y]). Rebuild each such pair
// from the arrival-order log, under whichever spelling came first. A pair is left alone when another
// key reaches into its path (`a[x]` changes how the merge treats the `[]` value), when it ends in an
// index or holds a `[]` of its own (those nest instead), and when the merge would drop it anyway.
foldBracketSpellings = function foldSpellings(obj, log, options, counts) {
    var keys = Object.keys(obj);
    var bases = [];
    var i;
    for (i = 0; i < keys.length; ++i) {
        var base = keys[i].slice(0, -2);
        if (keys[i].slice(-2) === '[]' && base !== '' && base.slice(-2) !== '[]' && has.call(obj, base) && base.indexOf('__proto__') === -1) {
            bases[bases.length] = base;
        }
    }
    if (bases.length === 0) {
        return;
    }

    var segmentsOf = { __proto__: null };
    var tree = { next: { __proto__: null } };
    try {
        for (i = 0; i < keys.length; ++i) {
            var segments = splitKeyIntoSegments(keys[i], options);
            segmentsOf[keys[i]] = segments;
            if (segments && segments.length > 0) {
                addToKeyTree(tree, segments);
            }
        }
    } catch (e) {
        // `strictDepth` throws here; leave the keys as they are so `parseKeys` throws the same error
        return;
    }

    var folds = { __proto__: null };
    for (var b = 0; b < bases.length; ++b) {
        var baseSegments = segmentsOf[bases[b]];
        var bracketSegments = segmentsOf[bases[b] + '[]'];
        var foldable = !!baseSegments
            && !!bracketSegments
            && bracketSegments.length === baseSegments.length + 1
            && bracketSegments[baseSegments.length] === '[]'
            && !(/^\[\d+\]$/).test(baseSegments[baseSegments.length - 1]);
        var node = tree;
        for (var s = 0; foldable && s < baseSegments.length; ++s) {
            foldable = baseSegments[s] !== '[]' && (s === 0 || node.ends === 0);
            node = node.next[baseSegments[s]];
        }
        // only the two spellings may reach this path: no key ends above it, and nothing else passes through it
        var bracketVal = obj[bases[b] + '[]'];
        if (
            foldable
            && node.passes === 2
            && !(options.allowEmptyArrays && (bracketVal === '' || (options.strictEmptyHandling && bracketVal === options.emptyValue)))
        ) {
            folds[bases[b]] = { first: null, vals: [] };
        }
    }

    for (i = 0; i < log.length; i += 2) {
        // a decoder can return a non-string key, which `obj[key]` coerced; a symbol stays its own key
        var key = typeof log[i] === 'symbol' ? '' : String(log[i]);
        var group = key.slice(-2) === '[]' ? key.slice(0, -2) : key;
        if (has.call(folds, group)) {
            folds[group].first = folds[group].first || key;
            folds[group].vals[folds[group].vals.length] = log[i + 1];
        }
    }

    var groups = Object.keys(folds);
    for (var g = 0; g < groups.length; ++g) {
        var vals = folds[groups[g]].vals;
        var folded = vals[0];
        for (var v = 1; v < vals.length; ++v) {
            // the first value can be an array the caller owns (a decoder's, or `emptyValue`), so only append in place to a copy
            folded = combineDuplicate(folded, vals[v], v > 1, options, counts);
        }
        var survivor = folds[groups[g]].first;
        delete obj[survivor === groups[g] ? groups[g] + '[]' : groups[g]]; // eslint-disable-line no-param-reassign
        obj[survivor] = folded; // eslint-disable-line no-param-reassign
    }
};

module.exports = function (str, opts) {
    var options = normalizeParseOptions(opts);

    if (str === '' || str === null || typeof str === 'undefined') {
        return options.plainObjects ? { __proto__: null } : {};
    }

    var isString = typeof str === 'string';
    var counts = { __proto__: null };
    var tempObj = isString ? parseValues(str, options, counts) : copyInput(str, options, counts);
    var obj = options.plainObjects ? { __proto__: null } : {};

    // Iterate over the keys and setup the new object

    // only object input, or a container from the decoder or `emptyValue`, can hold cycles, so other string input skips tracking them
    var merging = isString && !counts.shared ? null : getSideChannel();
    var keys = Object.keys(tempObj);
    for (var i = 0; i < keys.length; ++i) {
        var key = keys[i];
        if (isString && isFlatKey(key, options)) {
            obj[key] = has.call(obj, key) ? utils.merge(obj[key], tempObj[key], options, null, counts) : tempObj[key];
        } else {
            obj = utils.merge(obj, parseKeys(key, tempObj[key], options, isString), options, merging, counts);
        }
    }

    if (options.allowSparse === true) {
        return utils.useOwnCopies(obj, counts);
    }

    return utils.compact(obj, counts);
};
