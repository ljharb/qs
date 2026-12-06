'use strict';

var getSideChannel = require('side-channel');
var utils = require('./utils');
var formats = require('./formats');
var has = Object.prototype.hasOwnProperty;

var arrayPrefixGenerators = {
    brackets: function brackets(prefix) {
        return prefix + '[]';
    },
    comma: 'comma',
    indices: function indices(prefix, key) {
        return prefix + '[' + key + ']';
    },
    repeat: function repeat(prefix) {
        return prefix;
    }
};

var dotIndices = function dotIndices(prefix, key) {
    return prefix + '.' + key;
};

var isArray = Array.isArray;
var push = Array.prototype.push;
var pushToArray = function (arr, valueOrArray) {
    push.apply(arr, isArray(valueOrArray) ? valueOrArray : [valueOrArray]);
};

var toISO = Date.prototype.toISOString;
var arrayJoin = Array.prototype.join;
var arrayToString = Array.prototype.toString;

// the comma format joins a nested array into the same value, so the Dates in it are serialized the same way,
// and an array that is already being joined renders as empty, as in `utils.toCoercible`
var serializeJoinedDates = function serializeJoinedDates(value, serializeDate, ancestors) {
    if (value instanceof Date) {
        return serializeDate(value);
    }
    if (!isArray(value) || value.toString !== arrayToString || value.join !== arrayJoin) {
        return value;
    }
    var joining = ancestors || getSideChannel();
    if (joining.has(value)) {
        return '';
    }
    joining.set(value, true);
    var copy;
    for (var i = 0; i < value.length; i += 1) {
        var serialized = serializeJoinedDates(value[i], serializeDate, joining);
        if (!copy && serialized !== value[i]) {
            copy = [];
            for (var j = 0; j < i; j += 1) {
                copy[j] = value[j];
            }
        }
        if (copy) {
            copy[i] = serialized;
        }
    }
    joining['delete'](value);
    return copy || value;
};

var defaultFormat = formats['default'];
var defaults = {
    addQueryPrefix: false,
    allowDots: false,
    allowDotsForNumbers: false,
    allowEmptyArrays: false,
    arrayFormat: 'indices',
    charset: 'utf-8',
    charsetSentinel: false,
    commaRoundTrip: false,
    delimiter: '&',
    depth: Infinity,
    emptyValue: null,
    encode: true,
    encodeBracketsInKeys: false,
    encodeDotInKeys: false,
    encoder: utils.encode,
    encodeValuesOnly: false,
    filter: void undefined,
    format: defaultFormat,
    formatter: formats.formatters[defaultFormat],
    // deprecated
    indices: false,
    serializeDate: function serializeDate(date) {
        return toISO.call(date);
    },
    skipEmpty: false,
    skipNulls: false,
    strictEmptyHandling: false,
    strictNullHandling: false
};

var isNonNullishPrimitive = function isNonNullishPrimitive(v) {
    return typeof v === 'string'
        || typeof v === 'number'
        || typeof v === 'boolean'
        || typeof v === 'symbol'
        || typeof v === 'bigint';
};

// only an object can be part of a cycle, and without a `filter` function a primitive value stays primitive
var cannotCycle = function cannotCycle(value, filter) {
    return typeof filter !== 'function' && (!value || (typeof value !== 'object' && typeof value !== 'function'));
};

var encodeKeysOnly = function encodeKeysOnly(encoder, encodedValue) {
    return function (str, defaultEncoder, charset, type, format) {
        return type === 'value' && str === encodedValue ? str : encoder(str, defaultEncoder, charset, type, format);
    };
};

var bracketEscapes = {
    '%': '%25',
    '[': '%5B',
    ']': '%5D'
};
var escapeBracket = function escapeBracket(c) {
    return bracketEscapes[c];
};
// `parse` decodes a key once before splitting it on brackets, so a key that won't go through the encoder is escaped twice
var escapeBracketsInKey = function escapeBracketsInKey(key, keysEncoded) {
    var escaped = String(key).replace(/[%[\]]/g, escapeBracket);
    return keysEncoded ? escaped : escaped.replace(/%/g, '%25');
};

// the elements of a comma array are encoded before they are joined, so the
// joined value is encoded text and the formatter applies to it here: the
// recursive call below may see no encoder (encodeValuesOnly), and must not
// be the place that formats it
var joinCommaArray = function joinCommaArray(obj, encoder, formatter) {
    var joined = obj.length > 0 ? obj.length === 1 && obj[0] == null ? null : utils.toCoercible(obj).join(',') : void undefined;
    return typeof joined === 'string' && encoder ? formatter(joined) : joined;
};

var stringify = function stringify(
    object,
    prefix,
    generateArrayPrefix,
    commaRoundTrip,
    allowEmptyArrays,
    emptyHandling,
    encodeKey,
    encoder,
    filter,
    sort,
    allowDots,
    serializeDate,
    format,
    formatter,
    encodeValuesOnly,
    charset,
    sideChannel,
    depth,
    currentDepth
) {
    var obj = object;

    if (currentDepth > depth) {
        throw new RangeError('Input depth exceeded depth option of ' + depth);
    }

    // `sideChannel` maps each object being recursed into to its nearest enclosing occurrence on the current path.
    // `step` is the distance back to the previous occurrence of `object`; a cycle throws once `object` repeats at that
    // same distance again, and a top-level value doesn't count as an occurrence.
    var ancestor = cannotCycle(object, filter) ? void undefined : sideChannel.get(object);
    var step = 0;
    if (ancestor && ancestor.depth > 0) {
        step = currentDepth - ancestor.depth;
        if (ancestor.step === step) {
            throw new RangeError('Cyclic object value');
        }
    }

    obj = typeof filter === 'function' ? filter(prefix, obj) : obj;

    if (obj instanceof Date) {
        obj = serializeDate(obj);
    } else if (generateArrayPrefix === 'comma' && isArray(obj)) {
        obj = utils.maybeMap(obj, function (value) {
            return serializeJoinedDates(value, serializeDate);
        });
    }

    if (emptyHandling.strict && obj === emptyHandling.value) {
        // the formatter only rewrites text the encoder produced
        return encoder && !encodeValuesOnly ? formatter(encoder(prefix, defaults.encoder, charset, 'key', format)) : prefix;
    }
    if (obj === null) {
        obj = '';
    }

    if (isNonNullishPrimitive(obj) || utils.isBuffer(obj)) {
        if (encoder) {
            // the formatter only rewrites text the encoder produced: with encodeValuesOnly the key is raw
            var keyValue = encodeValuesOnly ? prefix : formatter(encoder(prefix, defaults.encoder, charset, 'key', format));
            return [keyValue + '=' + formatter(encoder(obj, defaults.encoder, charset, 'value', format))];
        }
        // with encode: false both sides are raw text, so the formatter must not run on them
        return [prefix + '=' + String(obj)];
    }

    var values = [];

    if (typeof obj === 'undefined') {
        return values;
    }

    var objKeys;
    if (generateArrayPrefix === 'comma' && isArray(obj)) {
        // we need to join elements in
        if (encoder) {
            obj = utils.maybeMap(obj, function (v) {
                return v == null ? v : encoder(v, defaults.encoder, charset, 'value', format);
            });
        }
        objKeys = [{ value: joinCommaArray(obj, encoder, formatter) }];
    } else if (isArray(filter)) {
        objKeys = filter;
    } else {
        var keys = Object.keys(obj);
        objKeys = sort ? keys.sort(sort) : keys;
    }

    var encodedPrefix = String(prefix);

    var adjustedPrefix = commaRoundTrip && isArray(obj) && obj.length === 1 ? encodedPrefix + '[]' : encodedPrefix;

    if (allowEmptyArrays && isArray(obj) && obj.length === 0 && Object.keys(obj).length === 0) {
        // the formatter only rewrites text the encoder produced
        return (encoder && !encodeValuesOnly ? formatter(encoder(adjustedPrefix, defaults.encoder, charset, 'key', format)) : adjustedPrefix) + '[]';
    }

    sideChannel.set(object, { depth: currentDepth, step: step });

    for (var j = 0; j < objKeys.length; ++j) {
        var key = objKeys[j];
        var value = typeof key === 'object' && key && typeof key.value !== 'undefined'
            ? key.value
            : obj[key];

        if (key == null || (emptyHandling.skip && value === emptyHandling.value)) {
            continue;
        }

        var encodedKey = encodeKey(key);
        var keyPrefix = isArray(obj)
            ? typeof generateArrayPrefix === 'function' ? generateArrayPrefix(adjustedPrefix, encodedKey) : adjustedPrefix
            : adjustedPrefix + (allowDots ? '.' + encodedKey : '[' + encodedKey + ']');

        pushToArray(values, stringify(
            value,
            keyPrefix,
            generateArrayPrefix,
            commaRoundTrip,
            allowEmptyArrays,
            emptyHandling,
            encodeKey,
            generateArrayPrefix === 'comma' && encoder && isArray(obj) ? (!encodeValuesOnly && encodeKeysOnly(encoder, value)) || null : encoder,
            filter,
            sort,
            allowDots,
            serializeDate,
            format,
            formatter,
            encodeValuesOnly,
            charset,
            sideChannel,
            depth,
            currentDepth + 1
        ));
    }

    if (ancestor) {
        sideChannel.set(object, ancestor);
    } else {
        sideChannel['delete'](object);
    }

    return values;
};

var normalizeStringifyOptions = function normalizeStringifyOptions(opts) {
    if (!opts) {
        return defaults;
    }

    if (typeof opts.allowEmptyArrays !== 'undefined' && typeof opts.allowEmptyArrays !== 'boolean') {
        throw new TypeError('`allowEmptyArrays` option can only be `true` or `false`, when provided');
    }

    if (typeof opts.encodeBracketsInKeys !== 'undefined' && typeof opts.encodeBracketsInKeys !== 'boolean') {
        throw new TypeError('`encodeBracketsInKeys` option can only be `true` or `false`, when provided');
    }

    if (typeof opts.encodeDotInKeys !== 'undefined' && typeof opts.encodeDotInKeys !== 'boolean') {
        throw new TypeError('`encodeDotInKeys` option can only be `true` or `false`, when provided');
    }

    if (opts.encoder !== null && typeof opts.encoder !== 'undefined' && typeof opts.encoder !== 'function') {
        throw new TypeError('Encoder has to be a function.');
    }

    var charset = opts.charset || defaults.charset;
    if (typeof opts.charset !== 'undefined' && opts.charset !== 'utf-8' && opts.charset !== 'iso-8859-1') {
        throw new TypeError('The charset option must be either utf-8, iso-8859-1, or undefined');
    }

    var format = formats['default'];
    if (typeof opts.format !== 'undefined') {
        if (!has.call(formats.formatters, opts.format)) {
            throw new TypeError('Unknown format option provided.');
        }
        format = opts.format;
    }
    var formatter = formats.formatters[format];

    var filter = defaults.filter;
    if (typeof opts.filter === 'function' || isArray(opts.filter)) {
        filter = opts.filter;
    }

    var arrayFormat;
    if (has.call(arrayPrefixGenerators, opts.arrayFormat)) {
        arrayFormat = opts.arrayFormat;
    } else if ('indices' in opts) {
        arrayFormat = opts.indices ? 'indices' : 'repeat';
    } else {
        arrayFormat = defaults.arrayFormat;
    }

    if (typeof opts.commaRoundTrip !== 'undefined' && typeof opts.commaRoundTrip !== 'boolean') {
        throw new TypeError('`commaRoundTrip` must be a boolean, or absent');
    }

    if (typeof opts.strictEmptyHandling !== 'undefined' && typeof opts.strictEmptyHandling !== 'boolean') {
        throw new TypeError('`strictEmptyHandling` option can only be `true` or `false`, when provided');
    }
    if (typeof opts.skipEmpty !== 'undefined' && typeof opts.skipEmpty !== 'boolean') {
        throw new TypeError('`skipEmpty` option can only be `true` or `false`, when provided');
    }

    var emptyValue = typeof opts.emptyValue === 'undefined' ? defaults.emptyValue : opts.emptyValue;
    if ((opts.strictNullHandling === true || opts.skipNulls === true) && emptyValue !== null) {
        throw new TypeError('`strictNullHandling` and `skipNulls` require `emptyValue` to be `null`, when provided');
    }

    var allowDots = typeof opts.allowDots === 'undefined' ? opts.encodeDotInKeys === true ? true : defaults.allowDots : !!opts.allowDots;

    if (typeof opts.allowDotsForNumbers !== 'undefined' && typeof opts.allowDotsForNumbers !== 'boolean') {
        throw new TypeError('`allowDotsForNumbers` option can only be `true` or `false`, when provided');
    }
    if (opts.allowDotsForNumbers && opts.allowDots !== true) {
        throw new TypeError('`allowDotsForNumbers` requires `allowDots` to be `true`');
    }
    if (opts.allowDotsForNumbers && arrayFormat !== 'indices') {
        throw new TypeError('`allowDotsForNumbers` requires `arrayFormat` to be `indices`');
    }

    return {
        addQueryPrefix: typeof opts.addQueryPrefix === 'boolean' ? opts.addQueryPrefix : defaults.addQueryPrefix,
        allowDots: allowDots,
        allowDotsForNumbers: !!opts.allowDotsForNumbers,
        allowEmptyArrays: typeof opts.allowEmptyArrays === 'boolean' ? !!opts.allowEmptyArrays : defaults.allowEmptyArrays,
        arrayFormat: arrayFormat,
        charset: charset,
        charsetSentinel: typeof opts.charsetSentinel === 'boolean' ? opts.charsetSentinel : defaults.charsetSentinel,
        commaRoundTrip: !!opts.commaRoundTrip,
        delimiter: typeof opts.delimiter === 'undefined' ? defaults.delimiter : opts.delimiter,
        depth: typeof opts.depth === 'number' ? opts.depth : defaults.depth,
        emptyValue: emptyValue,
        encode: typeof opts.encode === 'boolean' ? opts.encode : defaults.encode,
        encodeBracketsInKeys: typeof opts.encodeBracketsInKeys === 'boolean' ? opts.encodeBracketsInKeys : defaults.encodeBracketsInKeys,
        encodeDotInKeys: typeof opts.encodeDotInKeys === 'boolean' ? opts.encodeDotInKeys : defaults.encodeDotInKeys,
        encoder: typeof opts.encoder === 'function' ? opts.encoder : defaults.encoder,
        encodeValuesOnly: typeof opts.encodeValuesOnly === 'boolean' ? opts.encodeValuesOnly : defaults.encodeValuesOnly,
        filter: filter,
        format: format,
        formatter: formatter,
        serializeDate: typeof opts.serializeDate === 'function' ? opts.serializeDate : defaults.serializeDate,
        skipEmpty: opts.skipEmpty === true || opts.skipNulls === true,
        sort: typeof opts.sort === 'function' ? opts.sort : null,
        strictEmptyHandling: opts.strictEmptyHandling === true || opts.strictNullHandling === true
    };
};

module.exports = function (object, opts) {
    var obj = object;
    var options = normalizeStringifyOptions(opts);

    var objKeys;
    var filter;

    if (typeof options.filter === 'function') {
        filter = options.filter;
        obj = filter('', obj);
    } else if (isArray(options.filter)) {
        // a copy: `sort` below must not reorder the caller's array, and nested
        // levels take their key order from the sorted copy
        filter = options.filter.slice();
        objKeys = filter;
    }

    var keys = [];

    if (typeof obj !== 'object' || obj === null) {
        return '';
    }

    var generateArrayPrefix = options.allowDotsForNumbers ? dotIndices : arrayPrefixGenerators[options.arrayFormat];
    var commaRoundTrip = generateArrayPrefix === 'comma' && options.commaRoundTrip;

    if (!objKeys) {
        objKeys = Object.keys(obj);
    }

    if (options.sort) {
        objKeys.sort(options.sort);
    }

    var keysEncoded = options.encode && !options.encodeValuesOnly;
    var escapeKey = options.encodeBracketsInKeys ? function (key) {
        return escapeBracketsInKey(key, keysEncoded);
    } : String;
    var encodeKey = function (key) {
        var escaped = escapeKey(key);
        return options.allowDots && options.encodeDotInKeys ? escaped.replace(/\./g, '%2E') : escaped;
    };

    var emptyHandling = {
        skip: options.skipEmpty,
        strict: options.strictEmptyHandling,
        value: options.emptyValue
    };

    var sideChannel = getSideChannel();
    for (var i = 0; i < objKeys.length; ++i) {
        var key = objKeys[i];

        if (typeof key === 'undefined' || key === null) {
            continue;
        }

        var value = obj[key];

        if (options.skipEmpty && value === options.emptyValue) {
            continue;
        }

        var encodedKey = options.encodeDotInKeys ? escapeKey(key).replace(/\./g, '%2E') : escapeKey(key);

        pushToArray(keys, stringify(
            value,
            encodedKey,
            generateArrayPrefix,
            commaRoundTrip,
            options.allowEmptyArrays,
            emptyHandling,
            encodeKey,
            options.encode ? options.encoder : null,
            filter,
            options.sort,
            options.allowDots,
            options.serializeDate,
            options.format,
            options.formatter,
            options.encodeValuesOnly,
            options.charset,
            sideChannel,
            options.depth,
            0
        ));
    }

    var joined = keys.join(options.delimiter);
    var prefix = options.addQueryPrefix === true ? '?' : '';

    if (options.charsetSentinel) {
        if (options.charset === 'iso-8859-1') {
            // encodeURIComponent('&#10003;'), the "numeric entity" representation of a checkmark
            prefix += 'utf8=%26%2310003%3B' + options.delimiter;
        } else {
            // encodeURIComponent('✓')
            prefix += 'utf8=%E2%9C%93' + options.delimiter;
        }
    }

    return joined.length > 0 ? prefix + joined : '';
};
