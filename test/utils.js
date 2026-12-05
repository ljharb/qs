'use strict';

var test = require('tape');
var inspect = require('object-inspect');
var SaferBuffer = require('safer-buffer').Buffer;
var forEach = require('for-each');
var hasSymbols = require('has-symbols')();

var utils = require('../lib/utils');

test('merge()', function (t) {
    t.deepEqual(utils.merge(null, true), [null, true], 'merges true into null');

    t.deepEqual(utils.merge(null, [42]), [null, 42], 'merges null into an array');

    t.deepEqual(utils.merge({ a: 'b' }, { a: 'c' }), { a: ['b', 'c'] }, 'merges two objects with the same key');

    t.deepEqual(utils.merge(['b'], ''), ['b', ''], 'merges an empty string into an array instead of dropping it');

    t.deepEqual(utils.merge(['b'], null), ['b', null], 'merges null into an array instead of dropping it');

    t.deepEqual(utils.merge({ a: '1' }, 0), { a: '1', 0: true }, 'merges 0 into an object instead of dropping it');

    var mergeDate = new Date(0);
    t.deepEqual(utils.merge(mergeDate, { c: 'x' }), [new Date(0), { c: 'x' }], 'merges an object into a Date as two values');
    t.deepEqual(Object.keys(mergeDate), [], 'does not add a key to the Date target');
    t.deepEqual(utils.merge({ c: 'x' }, mergeDate), [{ c: 'x' }, new Date(0)], 'merges a Date into an object as two values without strictMerge');
    t.deepEqual(utils.merge(['x'], mergeDate), ['x', new Date(0)], 'appends a Date to an array');
    t.deepEqual(utils.merge(mergeDate, 'x'), [new Date(0), 'x'], 'merges a primitive into a Date as two values');
    t.deepEqual(Object.keys(mergeDate), [], 'does not add a primitive as a key on the Date target');

    var oneMerged = utils.merge({ foo: 'bar' }, { foo: { first: '123' } });
    t.deepEqual(oneMerged, { foo: ['bar', { first: '123' }] }, 'merges a standalone and an object into an array');

    var twoMerged = utils.merge({ foo: ['bar', { first: '123' }] }, { foo: { second: '456' } });
    t.deepEqual(twoMerged, { foo: { 0: 'bar', 1: { first: '123' }, second: '456' } }, 'merges a standalone and two objects into an array');

    var sandwiched = utils.merge({ foo: ['bar', { first: '123', second: '456' }] }, { foo: 'baz' });
    t.deepEqual(sandwiched, { foo: ['bar', { first: '123', second: '456' }, 'baz'] }, 'merges an object sandwiched by two standalones into an array');

    var nestedArrays = utils.merge({ foo: ['baz'] }, { foo: ['bar', 'xyzzy'] });
    t.deepEqual(nestedArrays, { foo: ['baz', 'bar', 'xyzzy'] });

    var noOptionsNonObjectSource = utils.merge({ foo: 'baz' }, 'bar');
    t.deepEqual(noOptionsNonObjectSource, { foo: 'baz', bar: true });

    var func = function f() {};
    func();
    t.deepEqual(
        utils.merge(func, { foo: 'bar' }),
        [func, { foo: 'bar' }],
        'functions can not be merged into'
    );

    func.bar = 'baz';
    t.deepEqual(
        utils.merge({ foo: 'bar' }, func),
        { foo: 'bar', bar: 'baz' },
        'functions can be merge sources'
    );

    t.test(
        'avoids invoking array setters unnecessarily',
        { skip: typeof Object.defineProperty !== 'function' },
        function (st) {
            var setCount = 0;
            var getCount = 0;
            var observed = [];
            Object.defineProperty(observed, 0, {
                get: function () {
                    getCount += 1;
                    return { bar: 'baz' };
                },
                set: function () { setCount += 1; }
            });
            utils.merge(observed, [null]);
            st.equal(setCount, 0);
            st.equal(getCount, 1);
            observed[0] = observed[0]; // eslint-disable-line no-self-assign
            st.equal(setCount, 1);
            st.equal(getCount, 2);
            st.end();
        }
    );

    t.end();
});

test('assign()', function (t) {
    var target = { a: 1, b: 2 };
    var source = { b: 3, c: 4 };
    var result = utils.assign(target, source);

    t.equal(result, target, 'returns the target');
    t.deepEqual(target, { a: 1, b: 3, c: 4 }, 'target and source are merged');
    t.deepEqual(source, { b: 3, c: 4 }, 'source is untouched');

    t.end();
});

test('combine()', function (t) {
    t.test('both arrays', function (st) {
        var a = [1];
        var b = [2];
        var combined = utils.combine(a, b);

        st.deepEqual(a, [1], 'a is not mutated');
        st.deepEqual(b, [2], 'b is not mutated');
        st.notEqual(a, combined, 'a !== combined');
        st.notEqual(b, combined, 'b !== combined');
        st.deepEqual(combined, [1, 2], 'combined is a + b');

        st.end();
    });

    t.test('one array, one non-array', function (st) {
        var aN = 1;
        var a = [aN];
        var bN = 2;
        var b = [bN];

        var combinedAnB = utils.combine(aN, b);
        st.deepEqual(b, [bN], 'b is not mutated');
        st.notEqual(aN, combinedAnB, 'aN + b !== aN');
        st.notEqual(a, combinedAnB, 'aN + b !== a');
        st.notEqual(bN, combinedAnB, 'aN + b !== bN');
        st.notEqual(b, combinedAnB, 'aN + b !== b');
        st.deepEqual([1, 2], combinedAnB, 'first argument is array-wrapped when not an array');

        var combinedABn = utils.combine(a, bN);
        st.deepEqual(a, [aN], 'a is not mutated');
        st.notEqual(aN, combinedABn, 'a + bN !== aN');
        st.notEqual(a, combinedABn, 'a + bN !== a');
        st.notEqual(bN, combinedABn, 'a + bN !== bN');
        st.notEqual(b, combinedABn, 'a + bN !== b');
        st.deepEqual([1, 2], combinedABn, 'second argument is array-wrapped when not an array');

        st.end();
    });

    t.test('neither is an array', function (st) {
        var combined = utils.combine(1, 2);
        st.notEqual(1, combined, '1 + 2 !== 1');
        st.notEqual(2, combined, '1 + 2 !== 2');
        st.deepEqual([1, 2], combined, 'both arguments are array-wrapped when not an array');

        st.end();
    });

    t.test('a primitive after a primitive or an empty array', function (st) {
        forEach([null, undefined, '', 'b', 0, 1, false, true], function (b) {
            st.deepEqual(utils.combine('a', b), ['a', b], inspect(b) + ' after a primitive is a two-element array');
            st.deepEqual(utils.combine(null, b), [null, b], inspect(b) + ' after `null` is a two-element array');
            st.deepEqual(utils.combine(undefined, b), [undefined, b], inspect(b) + ' after `undefined` is a two-element array');

            var empty = [];
            var combined = utils.combine(empty, b);
            st.deepEqual(combined, [b], inspect(b) + ' after an empty array is a one-element array');
            st.notEqual(combined, empty, inspect(b) + ' after an empty array is a new array');
            st.deepEqual(empty, [], inspect(b) + ' does not mutate the empty array');
        });

        st.end();
    });

    t.test('an object or function after a primitive or an empty array', function (st) {
        var obj = { b: 1 };
        var fn = function () {};

        st.deepEqual(utils.combine('a', obj), ['a', obj], 'an object after a primitive is an element');
        st.deepEqual(utils.combine([], obj), [obj], 'an object after an empty array is an element');
        st.deepEqual(utils.combine('a', fn), ['a', fn], 'a function after a primitive is an element');
        st.deepEqual(utils.combine([], fn), [fn], 'a function after an empty array is an element');
        st.deepEqual(utils.combine('a', []), ['a'], 'an empty array after a primitive spreads to nothing');
        st.deepEqual(utils.combine([], []), [], 'two empty arrays combine to an empty array');

        st.end();
    });

    t.test('an empty array that is not concat-spreadable', { skip: !hasSymbols || typeof Symbol.isConcatSpreadable !== 'symbol' || [].concat(Object.defineProperty([], Symbol.isConcatSpreadable, { value: false })).length !== 1 }, function (st) {
        var unspreadable = [];
        unspreadable[Symbol.isConcatSpreadable] = false;

        var combined = utils.combine(unspreadable, 'b');
        st.equal(combined.length, 2, 'is kept as an element, not spread');
        st.equal(combined[0], unspreadable, 'is the first element');
        st.equal(combined[1], 'b', 'is followed by the primitive');

        st.end();
    });

    t.end();
});

test('decode', function (t) {
    t.equal(
        utils.decode('a+b'),
        'a b',
        'decodes + to space'
    );

    t.equal(
        utils.decode('name%2Eobj'),
        'name.obj',
        'decodes a string'
    );
    t.equal(
        utils.decode('name%2Eobj%2Efoo', null, 'iso-8859-1'),
        'name.obj.foo',
        'decodes a string in iso-8859-1'
    );

    t.test('strings with no percent sign', function (st) {
        st.equal(utils.decode(''), '', 'empty string');
        st.equal(utils.decode('abc'), 'abc', 'returns a plain string unchanged');
        st.equal(utils.decode('abc', null, 'iso-8859-1'), 'abc', 'returns a plain string unchanged in iso-8859-1');
        st.equal(utils.decode('a++b+'), 'a  b ', 'decodes every + to a space');
        st.equal(utils.decode('a++b+', null, 'iso-8859-1'), 'a  b ', 'decodes every + to a space in iso-8859-1');
        st.equal(utils.decode('\uD800x\uDC00'), '\uD800x\uDC00', 'leaves lone surrogates unchanged');
        st.equal(utils.decode('😀+'), '😀 ', 'leaves surrogate pairs unchanged');
        st.equal(utils.decode('a=b&c'), 'a=b&c', 'leaves delimiters unchanged');

        st.end();
    });

    t.test('strings with a percent sign', function (st) {
        st.equal(utils.decode('a+%20b'), 'a  b', 'decodes both + and an escape');
        st.equal(utils.decode('%E9+x', null, 'iso-8859-1'), 'é x', 'decodes both + and an escape in iso-8859-1');
        st.equal(utils.decode('a+%'), 'a %', 'decodes + even when the escape is malformed');
        st.equal(utils.decode('a+%E0%A4%A'), 'a %E0%A4%A', 'decodes + even when the escape is truncated');

        st.end();
    });

    t.test('non-strings', function (st) {
        forEach([null, undefined], function (nullish) {
            st['throws'](
                function () { utils.decode(nullish); },
                TypeError,
                inspect(nullish) + ' is not a string'
            );
        });
        st['throws'](
            function () { utils.decode(['a']); },
            TypeError,
            'an array is not a string'
        );

        /* eslint no-new-wrappers: 0 */
        st.equal(utils.decode(new String('ab')), 'ab', 'a boxed string decodes to a primitive');
        st.equal(utils.decode(new String('a+b')), 'a b', 'a boxed string with + decodes to a primitive');
        st.equal(utils.decode(new String('a%20b')), 'a b', 'a boxed string with an escape decodes to a primitive');

        st.end();
    });

    t.end();
});

test('encode', function (t) {
    forEach([null, undefined], function (nullish) {
        t['throws'](
            function () { utils.encode(nullish); },
            TypeError,
            inspect(nullish) + ' is not a string'
        );
    });

    t.equal(utils.encode(''), '', 'empty string returns itself');
    t.deepEqual(utils.encode([]), [], 'empty array returns itself');
    t.equal(utils.encode({ length: 0 }), '%5Bobject%20Object%5D', 'empty non-array arraylike is coerced and encoded');

    t.test('symbols', { skip: !hasSymbols }, function (st) {
        st.equal(utils.encode(Symbol('x')), 'Symbol%28x%29', 'symbol is encoded');

        st.end();
    });

    t.equal(
        utils.encode('(abc)'),
        '%28abc%29',
        'encodes parentheses'
    );
    t.equal(
        utils.encode({ toString: function () { return '(abc)'; } }),
        '%28abc%29',
        'toStrings and encodes parentheses'
    );

    t.equal(
        utils.encode('abc 123 💩', null, 'iso-8859-1'),
        'abc%20123%20%26%23128169%3B',
        'encodes in iso-8859-1'
    );

    t.equal(
        utils.encode('\uD83D\uDE00 \uD800\uDBFF\uDFFF', null, 'iso-8859-1'),
        '%26%23128512%3B%20%26%2365533%3B%26%231114111%3B',
        'encodes a surrogate pair as one numeric entity of its code point in iso-8859-1'
    );
    t.equal(
        utils.encode('\uD83D \uDCA9\uD83D', null, 'iso-8859-1'),
        '%26%2365533%3B%20%26%2365533%3B%26%2365533%3B',
        'encodes lone and reversed surrogates as the U+FFFD numeric entity in iso-8859-1'
    );

    var longString = '';
    var expectedString = '';
    for (var i = 0; i < 1500; i++) {
        longString += ' ';
        expectedString += '%20';
    }

    t.equal(
        utils.encode(longString),
        expectedString,
        'encodes a long string'
    );

    var boundary = '';
    var expected = '';
    for (var j = 0; j < 1023; j++) {
        boundary += 'a';
        expected += 'a';
    }
    boundary += '😀';
    expected += '%F0%9F%98%80';

    t.equal(
        utils.encode(boundary),
        expected,
        'encodes a surrogate pair split across long-string chunks'
    );

    var laterBoundary = '';
    var laterExpected = '';
    for (var k = 0; k < 2047; k++) {
        laterBoundary += 'a';
        laterExpected += 'a';
    }
    laterBoundary += '😀';
    laterExpected += '%F0%9F%98%80';

    t.equal(
        utils.encode(laterBoundary),
        laterExpected,
        'encodes a surrogate pair split across a later chunk boundary'
    );

    var twoPairs = '';
    for (k = 0; k < 1023; k++) {
        twoPairs += 'a';
    }
    twoPairs += '😀';
    for (k = 0; k < 1022; k++) {
        twoPairs += 'b';
    }
    twoPairs += '😀';

    t.equal(
        (utils.encode(twoPairs).match(/%F0%9F%98%80/g) || []).length,
        2,
        'encodes two surrogate pairs each split across a chunk boundary'
    );

    var roundTrip = '';
    for (k = 0; k < 1023; k++) {
        roundTrip += 'a';
    }
    roundTrip += '😀';

    t.equal(
        decodeURIComponent(utils.encode(roundTrip)),
        roundTrip,
        'a boundary-split surrogate pair round-trips through decodeURIComponent'
    );

    var loneBoundary = '';
    var loneExpected = '';
    for (k = 0; k < 1023; k++) {
        loneBoundary += 'a';
        loneExpected += 'a';
    }
    loneBoundary += '\uD83DX';
    loneExpected += '%EF%BF%BDX';

    t.equal(
        utils.encode(loneBoundary),
        loneExpected,
        'a lone high surrogate at a chunk boundary encodes the same as mid-chunk'
    );

    t.equal(
        utils.encode(loneBoundary.slice(0, 1023) + '\uDC00X'),
        loneExpected.slice(0, 1023) + '%EF%BF%BDX',
        'a lone low surrogate at a chunk boundary does not consume the next character'
    );
    t.equal(
        utils.encode(loneBoundary.slice(0, 1024)),
        loneExpected.slice(0, 1023) + '%EF%BF%BD',
        'a lone high surrogate ending a string of exactly one chunk encodes as U+FFFD'
    );

    t.test('chunk boundaries after a leading reserved character', function (st) {
        var spaced = ' ';
        var spacedExpected = '%20';
        for (var n = 0; n < 1022; n++) {
            spaced += 'a';
            spacedExpected += 'a';
        }

        st.equal(
            utils.encode(spaced + '😀'),
            spacedExpected + '%F0%9F%98%80',
            'a surrogate pair split across the first chunk boundary'
        );
        st.equal(
            utils.encode(spaced + spaced.slice(1) + 'a😀'),
            spacedExpected + spacedExpected.slice(3) + 'a%F0%9F%98%80',
            'a surrogate pair split across a later chunk boundary'
        );
        st.equal(
            utils.encode(spaced + '\uD83DX'),
            spacedExpected + '%EF%BF%BDX',
            'a lone high surrogate at a chunk boundary'
        );
        st.equal(
            utils.encode(spaced + 'a\uDC00X'),
            spacedExpected + 'a%EF%BF%BDX',
            'a lone low surrogate at a chunk boundary'
        );

        var a1024 = spaced.slice(1) + 'aa';
        st.equal(
            utils.encode(a1024 + ' \uD83D'),
            a1024 + '%20%EF%BF%BD',
            'a lone high surrogate ending the chunk that starts after a long unreserved run'
        );

        st.end();
    });

    t.test('every ASCII character, alone and after an unreserved prefix', function (st) {
        var ascii = '';
        for (var c = 0; c < 0x80; c++) {
            ascii += String.fromCharCode(c);
        }

        var common = '%00%01%02%03%04%05%06%07%08%09%0A%0B%0C%0D%0E%0F%10%11%12%13%14%15%16%17%18%19%1A%1B%1C%1D%1E%1F%20%21%22%23%24%25%26%27';
        var tail = '%2B%2C-.%2F0123456789%3A%3B%3C%3D%3E%3F%40ABCDEFGHIJKLMNOPQRSTUVWXYZ%5B%5C%5D%5E_%60abcdefghijklmnopqrstuvwxyz%7B%7C%7D';
        var expectedByFormat = {
            RFC1738: common + '()%2A' + tail + '~%7F',
            RFC3986: common + '%28%29%2A' + tail + '~%7F'
        };

        var unreserved = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-._';
        var prefixLengths = [0, 2, 13, 14, 15, 29, 30, 31, 32, 33, 65];

        forEach([undefined, 'RFC1738', 'RFC3986'], function (format) {
            var expectedAscii = expectedByFormat[format || 'RFC3986'];
            st.equal(utils.encode(ascii, null, 'utf-8', null, format), expectedAscii, 'all of ASCII at once in ' + format);

            var expectedChars = expectedAscii.match(/%[0-9A-F]{2}|[^%]/g);
            st.equal(expectedChars.length, 0x80, 'one expected encoding per ASCII character in ' + format);

            forEach(prefixLengths, function (prefixLength) {
                var prefix = unreserved.slice(0, prefixLength);
                var actual = [];
                var wanted = [];
                for (var code = 0; code < 0x80; code++) {
                    actual[actual.length] = utils.encode(prefix + String.fromCharCode(code) + 'cd', null, 'utf-8', null, format);
                    wanted[wanted.length] = prefix + expectedChars[code] + 'cd';
                }
                st.deepEqual(actual, wanted, 'each ASCII character after a ' + prefixLength + '-character unreserved prefix in ' + format);
            });
        });

        st.end();
    });

    t.equal(
        utils.encode('\x28\x29'),
        '%28%29',
        'encodes parens normally'
    );
    t.equal(
        utils.encode('\x28\x29', null, null, null, 'RFC1738'),
        '()',
        'does not encode parens in RFC1738'
    );

    t.equal(
        utils.encode('☺ ퟿  ￿', null, 'iso-8859-1'),
        '%26%239786%3B%20%26%2355295%3B%20%26%2357344%3B%20%26%2365535%3B',
        'encodes each BMP character outside latin1 and outside the surrogate range as one numeric entity in iso-8859-1'
    );

    t.equal(
        utils.encode('~*()'),
        '~%2A%28%29',
        'leaves `~` unencoded, and encodes `*` and parens, by default'
    );
    t.equal(
        utils.encode('~*()', null, null, null, 'RFC3986'),
        '~%2A%28%29',
        'leaves `~` unencoded, and encodes `*` and parens, in RFC3986'
    );
    t.equal(
        utils.encode('~*() ', null, null, null, 'RFC1738'),
        '~%2A()%20',
        'leaves `~` and parens unencoded, and encodes `*` and spaces, in RFC1738'
    );

    // todo RFC1738 format

    t.equal(
        utils.encode('Āက豈'),
        '%C4%80%E1%80%80%EF%A4%80',
        'encodes multibyte chars'
    );

    t.equal(
        utils.encode('\uD83D \uDCA9'),
        '%EF%BF%BD%20%EF%BF%BD',
        'encodes lone surrogates as U+FFFD, without consuming the next character'
    );
    t.equal(
        utils.encode('\uDCA9\uD83D'),
        '%EF%BF%BD%EF%BF%BD',
        'encodes a reversed surrogate pair as two U+FFFD'
    );
    t.equal(
        utils.encode('x\uD83D'),
        'x%EF%BF%BD',
        'encodes a trailing lone high surrogate as U+FFFD'
    );
    t.equal(
        utils.encode('\uD83D\uD83D\uDCA9'),
        '%EF%BF%BD%F0%9F%92%A9',
        'a lone high surrogate does not prevent the following pair from encoding'
    );
    t.equal(
        utils.encode('\uD83D\uE000'),
        '%EF%BF%BD%EE%80%80',
        'a high surrogate followed by a code unit above the low surrogate range is not combined'
    );
    t.equal(
        utils.encode('\uDC00\uDC00'),
        '%EF%BF%BD%EF%BF%BD',
        'a low surrogate followed by a low surrogate is not combined'
    );

    t.test('unreserved characters', function (st) {
        var formatNames = [undefined, 'RFC1738', 'RFC3986'];
        var unreserved = 'abcxyzABCXYZ0123456789-._';

        forEach(formatNames, function (format) {
            st.equal(utils.encode(unreserved, null, 'utf-8', null, format), unreserved, 'returned as-is in ' + format);
        });

        var long = '';
        for (var n = 0; n < 3000; n++) {
            long += unreserved.charAt(n % unreserved.length);
        }
        st.equal(utils.encode(long), long, 'a long unreserved string spanning several chunks is returned as-is');
        st.equal(utils.encode(long + ' \uD83D\uDE00'), long + '%20%F0%9F%98%80', 'a long unreserved prefix is kept before encoding the rest');

        var pairAtBoundary = ' ';
        for (var m = 0; m < 1022; m++) {
            pairAtBoundary += 'a';
        }

        // chunks start after the copied prefix, so put the pair across the first chunk boundary past it
        var prefixThenPair = long.slice(0, 100) + pairAtBoundary;
        st.equal(
            utils.encode(prefixThenPair + '\uD83D\uDE00'),
            long.slice(0, 100) + '%20' + pairAtBoundary.slice(1) + '%F0%9F%98%80',
            'a surrogate pair split across a chunk boundary still encodes after a copied prefix'
        );

        for (var len = 14; len <= 18; len++) {
            st.equal(utils.encode(long.slice(0, len) + ' '), long.slice(0, len) + '%20', 'a ' + len + '-char prefix is kept before a reserved char');
            st.equal(utils.encode(long.slice(0, len)), long.slice(0, len), 'a ' + len + '-char unreserved string is returned as-is');
        }

        st.equal(utils.encode(123), '123', 'a number is stringified');
        st.equal(utils.encode(-1.5), '-1.5', 'a negative float is stringified');
        st.equal(utils.encode(true), 'true', 'a boolean is stringified');
        st.equal(utils.encode('a b'), 'a%20b', 'a space still goes through the encoder');

        st.end();
    });

    t.end();
});

test('isBuffer()', function (t) {
    var fn = function () {};
    fn();
    forEach([null, undefined, true, false, '', 'abc', 42, 0, NaN, {}, [], fn, /a/g], function (x) {
        t.equal(utils.isBuffer(x), false, inspect(x) + ' is not a buffer');
    });

    var fakeBuffer = { constructor: Buffer };
    t.equal(utils.isBuffer(fakeBuffer), false, 'fake buffer is not a buffer');

    forEach(['x', 1, true, {}, [], { isBuffer: true }], function (notCallable) {
        var obj = { constructor: { isBuffer: notCallable } };
        t.doesNotThrow(function () { utils.isBuffer(obj); }, 'non-callable `constructor.isBuffer` (' + inspect(notCallable) + ') does not throw');
        t.equal(utils.isBuffer(obj), false, 'non-callable `constructor.isBuffer` (' + inspect(notCallable) + ') is not a buffer');
    });

    var nullObject = { __proto__: null, constructor: { __proto__: null, isBuffer: 'y' } };
    t.equal(utils.isBuffer(nullObject), false, 'null object with non-callable `constructor.isBuffer` is not a buffer');

    var duckBuffer = { constructor: { isBuffer: function () { return true; } } };
    t.equal(utils.isBuffer(duckBuffer), true, 'callable `constructor.isBuffer` is still honored');

    var saferBuffer = SaferBuffer.from('abc');
    t.equal(utils.isBuffer(saferBuffer), true, 'SaferBuffer instance is a buffer');

    var buffer = SaferBuffer.from('abc');
    t.notEqual(saferBuffer, buffer, 'different buffer instances');
    t.equal(utils.isBuffer(buffer), true, 'another Buffer instance is a buffer');
    t.end();
});

test('isPrimitive()', function (t) {
    forEach([undefined, null, true, false, 0, -0, 42, NaN, Infinity, '', 'abc'].concat(hasSymbols ? [Symbol('x')] : []), function (primitive) {
        t.equal(utils.isPrimitive(primitive), true, inspect(primitive) + ' is a primitive');
    });

    forEach([{}, Object(0), Object(''), Object(false), new Date(0)].concat(function () {}, [], /a/g), function (nonPrimitive) {
        t.equal(utils.isPrimitive(nonPrimitive), false, inspect(nonPrimitive) + ' is not a primitive');
    });

    t.end();
});

test('isRegExp()', function (t) {
    t.equal(utils.isRegExp(/a/g), true, 'RegExp is a RegExp');
    t.equal(utils.isRegExp(new RegExp('a', 'g')), true, 'new RegExp is a RegExp');
    t.equal(utils.isRegExp(new Date()), false, 'Date is not a RegExp');

    forEach([undefined, null, true, false, 0, -0, 42, NaN, Infinity, '', 'abc'].concat(hasSymbols ? [Symbol('x')] : []), function (primitive) {
        t.equal(utils.isRegExp(primitive), false, inspect(primitive) + ' is not a RegExp');
    });

    t.end();
});
