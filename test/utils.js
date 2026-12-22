'use strict';

var test = require('tape');
var inspect = require('object-inspect');
var SaferBuffer = require('safer-buffer').Buffer;
var forEach = require('for-each');
var v = require('es-value-fixtures');

var utils = require('../lib/utils');

test('merge()', function (t) {
    t.deepEqual(utils.merge(null, true), [null, true], 'merges true into null');

    t.deepEqual(utils.merge(null, [42]), [null, 42], 'merges null into an array');

    t.deepEqual(utils.merge({ a: 'b' }, { a: 'c' }), { a: ['b', 'c'] }, 'merges two objects with the same key');

    t.deepEqual(
        utils.merge({ a: '1' }, '', { strictMerge: true }),
        [{ a: '1' }, ''],
        'merges an empty string into an object instead of dropping it'
    );

    t.deepEqual(
        utils.merge({ a: '1' }, null, { strictMerge: true }),
        [{ a: '1' }, null],
        'merges null into an object instead of dropping it'
    );

    t.deepEqual(utils.merge({ a: '1' }, 0, { strictMerge: true }), [{ a: '1' }, 0], 'merges 0 into an object instead of dropping it');

    var mergeDate = new Date(0);
    t.deepEqual(utils.merge(mergeDate, { c: 'x' }), [new Date(0), { c: 'x' }], 'merges an object into a Date as two values');
    t.deepEqual(Object.keys(mergeDate), [], 'does not add a key to the Date target');
    t.deepEqual(utils.merge({ c: 'x' }, mergeDate, { strictMerge: true }), [{ c: 'x' }, new Date(0)], 'merges a Date into an object as two values');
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

    t.test('with overflow objects (from arrayLimit)', function (st) {
        // arrayLimit is max index, so with limit 0, max index 0 is allowed (1 element)
        // To create overflow, need 2+ elements with limit 0, or 3+ with limit 1, etc.
        st.test('merges primitive into overflow object at next index', function (s2t) {
            // Create an overflow object via combine: 3 elements (indices 0-2) with limit 0
            var overflow = utils.combine(['a', 'b'], 'c', 0, false);
            s2t.ok(utils.isOverflow(overflow), 'overflow object is marked');
            var merged = utils.merge(overflow, 'd');
            s2t.deepEqual(merged, { 0: 'a', 1: 'b', 2: 'c', 3: 'd' }, 'adds primitive at next numeric index');

            s2t.end();
        });

        st.test('merges primitive into regular object with numeric keys normally', function (s2t) {
            var obj = { 0: 'a', 1: 'b' };
            s2t.notOk(utils.isOverflow(obj), 'plain object is not marked as overflow');
            var merged = utils.merge(obj, 'c');
            s2t.deepEqual(merged, { 0: 'a', 1: 'b', c: true }, 'adds primitive as key (not at next index)');
            s2t.end();
        });

        st.test('merges primitive into object with non-numeric keys normally', function (s2t) {
            var obj = { foo: 'bar' };
            var merged = utils.merge(obj, 'baz');
            s2t.deepEqual(merged, { foo: 'bar', baz: true }, 'adds primitive as key with value true');

            s2t.end();
        });

        st.test('with strictMerge, wraps object and primitive in array', function (s2t) {
            var obj = { foo: 'bar' };
            var merged = utils.merge(obj, 'baz', { strictMerge: true });
            s2t.deepEqual(merged, [{ foo: 'bar' }, 'baz'], 'wraps in array with strictMerge');
            s2t.end();
        });

        st.test('with strictMerge, repeated conflicts append instead of nesting a new wrapper', function (s2t) {
            var opts = { strictMerge: true };
            var wrapped = utils.merge({ foo: 'bar' }, 'baz', opts);
            s2t.deepEqual(wrapped, [{ foo: 'bar' }, 'baz'], 'first conflict wraps in an array');

            var withObject = utils.merge(wrapped, { qux: 'quux' }, opts);
            s2t.deepEqual(
                withObject,
                { 0: { foo: 'bar' }, 1: 'baz', qux: 'quux' },
                'merging an object converts the wrapper to an object'
            );

            var second = utils.merge(withObject, 'corge', opts);
            s2t.deepEqual(
                second,
                { 0: { foo: 'bar' }, 1: 'baz', 2: 'corge', qux: 'quux' },
                'a second conflict appends at the next index'
            );

            var third = utils.merge(second, 'grault', opts);
            s2t.deepEqual(
                third,
                { 0: { foo: 'bar' }, 1: 'baz', 2: 'corge', 3: 'grault', qux: 'quux' },
                'a third conflict appends again, so nesting depth stays constant'
            );

            s2t.end();
        });

        st.test('with strictMerge, repeated conflicts when the primitive comes first', function (s2t) {
            var opts = { strictMerge: true };
            var wrapped = utils.merge('baz', { foo: 'bar' }, opts);
            s2t.deepEqual(wrapped, ['baz', { foo: 'bar' }], 'first conflict wraps in an array');

            var withObject = utils.merge(wrapped, { qux: 'quux' }, opts);
            s2t.deepEqual(withObject, { 0: 'baz', 1: { foo: 'bar' }, qux: 'quux' }, 'merging an object converts the wrapper to an object');
            s2t.deepEqual(
                utils.merge(withObject, 'corge', opts),
                { 0: 'baz', 1: { foo: 'bar' }, 2: 'corge', qux: 'quux' },
                'a second conflict appends at the next index'
            );

            var combined = utils.merge('baz', ['corge'], opts);
            s2t.deepEqual(
                utils.merge(utils.merge(combined, { qux: 'quux' }, opts), 'grault', opts),
                [{ 0: 'baz', 1: 'corge', qux: 'quux' }, 'grault'],
                'a primitive combined with an array is not a conflict container'
            );

            s2t.end();
        });

        st.test('with strictMerge, a caller-supplied array is still wrapped, not appended to', function (s2t) {
            var merged = utils.merge({ 0: 'a', 1: 'b' }, 'c', { strictMerge: true });
            s2t.deepEqual(merged, [{ 0: 'a', 1: 'b' }, 'c'], 'an unmarked object with numeric keys is wrapped');
            s2t.end();
        });

        st.test('with strictMerge, throws instead of appending a conflict past arrayLimit with throwOnLimitExceeded', function (s2t) {
            var appendConflict = function (options) {
                var wrapped = utils.merge({ foo: 'bar' }, 'baz', { strictMerge: true });
                var container = utils.merge(wrapped, { qux: 'quux' }, { strictMerge: true });
                return utils.merge(container, 'corge', options);
            };

            s2t['throws'](
                function () { appendConflict({ strictMerge: true, arrayLimit: 1, throwOnLimitExceeded: true }); },
                new RangeError('Array limit exceeded. Only 1 element allowed in an array.'),
                'appending to a two-element container past arrayLimit throws'
            );
            s2t['throws'](
                function () { appendConflict({ strictMerge: true, arrayLimit: 2, throwOnLimitExceeded: true }); },
                new RangeError('Array limit exceeded. Only 2 elements allowed in an array.'),
                'uses the plural message when arrayLimit is not 1'
            );
            s2t.deepEqual(
                appendConflict({ strictMerge: true, arrayLimit: 3, throwOnLimitExceeded: true }),
                { 0: { foo: 'bar' }, 1: 'baz', 2: 'corge', qux: 'quux' },
                'appends while the container stays within arrayLimit'
            );
            s2t.deepEqual(
                appendConflict({ strictMerge: true, arrayLimit: 1 }),
                { 0: { foo: 'bar' }, 1: 'baz', 2: 'corge', qux: 'quux' },
                'still appends past arrayLimit without throwOnLimitExceeded, since the container is already an object'
            );

            s2t.end();
        });

        st.test('with strictMerge, a conflict appends after numeric keys already in its container', function (s2t) {
            var opts = { strictMerge: true };

            var container = utils.merge(utils.merge({ foo: 'bar' }, 'baz', opts), { qux: 'quux' }, opts);
            var withIndex = utils.merge(container, { 2: 'keep' }, opts);
            s2t.deepEqual(
                utils.merge(withIndex, 'corge', opts),
                { 0: { foo: 'bar' }, 1: 'baz', 2: 'keep', 3: 'corge', qux: 'quux' },
                'a numeric key merged into the container is not overwritten'
            );

            var sparse = [];
            sparse[2] = 'keep';
            var extended = utils.merge(utils.merge({ foo: 'bar' }, 'baz', opts), sparse, opts);
            s2t.deepEqual(extended, [{ foo: 'bar' }, 'baz', 'keep'], 'an indexed value extends the container while it is an array');
            var converted = utils.merge(extended, { qux: 'quux' }, opts);
            s2t.deepEqual(
                utils.merge(converted, 'corge', opts),
                { 0: { foo: 'bar' }, 1: 'baz', 2: 'keep', 3: 'corge', qux: 'quux' },
                'converting the container to an object keeps its last index'
            );

            s2t.end();
        });

        st.test('enforces arrayLimit on the two-element array built for colliding values', function (s2t) {
            s2t['throws'](
                function () { utils.merge({ foo: 'bar' }, 'baz', { strictMerge: true, arrayLimit: 1, throwOnLimitExceeded: true }); },
                new RangeError('Array limit exceeded. Only 1 element allowed in an array.'),
                'a strictMerge conflict throws at arrayLimit 1'
            );
            s2t['throws'](
                function () { utils.merge('a', 'b', { arrayLimit: 0, throwOnLimitExceeded: true }); },
                new RangeError('Array limit exceeded. Only 0 elements allowed in an array.'),
                'two colliding primitives throw at arrayLimit 0'
            );

            var conflict = utils.merge({ foo: 'bar' }, 'baz', { strictMerge: true, arrayLimit: 1 });
            s2t.ok(utils.isOverflow(conflict), 'without throwOnLimitExceeded, a strictMerge conflict converts to an overflow object');
            s2t.deepEqual(conflict, { 0: { foo: 'bar' }, 1: 'baz' }, 'holding both values');

            var pair = utils.merge('a', 'b', { arrayLimit: 1 });
            s2t.ok(utils.isOverflow(pair), 'without throwOnLimitExceeded, two colliding primitives convert to an overflow object');
            s2t.deepEqual(pair, { 0: 'a', 1: 'b' }, 'holding both values');

            s2t.deepEqual(
                utils.merge({ foo: 'bar' }, 'baz', { strictMerge: true, arrayLimit: 2, throwOnLimitExceeded: true }),
                [{ foo: 'bar' }, 'baz'],
                'a strictMerge conflict within arrayLimit is still an array'
            );
            s2t.deepEqual(
                utils.merge('a', 'b', { arrayLimit: 2, throwOnLimitExceeded: true }),
                ['a', 'b'],
                'two colliding primitives within arrayLimit are still an array'
            );

            s2t.end();
        });

        st.test('seeds an overflow container index from the keys it already holds', function (s2t) {
            var overflow = utils.combine(['a'], 'b', 0, false);
            s2t.ok(utils.isOverflow(overflow), 'the source is an overflow object');

            var merged = utils.merge({ 2: 'keep', z: 'zz' }, overflow);
            s2t.ok(utils.isOverflow(merged), 'the result is marked as overflow');
            s2t.deepEqual(
                utils.merge(merged, 'c'),
                { 0: 'a', 1: 'b', 2: 'keep', 3: 'c', z: 'zz' },
                'the next value lands after the highest numeric key the container already held'
            );

            s2t.end();
        });

        st.test('merges overflow object into primitive', function (s2t) {
            // Create an overflow object via combine: 2 elements (indices 0-1) with limit 0
            var overflow = utils.combine(['a'], 'b', 0, false);
            s2t.ok(utils.isOverflow(overflow), 'overflow object is marked');
            var merged = utils.merge('c', overflow);
            s2t.ok(utils.isOverflow(merged), 'result is also marked as overflow');
            s2t.deepEqual(merged, { 0: 'c', 1: 'a', 2: 'b' }, 'creates object with primitive at 0, source values shifted');

            s2t.end();
        });

        st.test('merges overflow object into primitive with plainObjects', function (s2t) {
            var overflow = utils.combine(['a'], 'b', 0, false);
            s2t.ok(utils.isOverflow(overflow), 'overflow object is marked');
            var merged = utils.merge('c', overflow, { plainObjects: true });
            s2t.ok(utils.isOverflow(merged), 'result is also marked as overflow');
            s2t.deepEqual(merged, { __proto__: null, 0: 'c', 1: 'a', 2: 'b' }, 'creates null-proto object with primitive at 0');

            s2t.end();
        });

        st.test('merges an overflow object without index 0 into a primitive, keeping its indices', function (s2t) {
            var overflow = utils.markOverflow({ 20: 'y' }, 20);
            var merged = utils.merge('c', overflow);
            s2t.ok(utils.isOverflow(merged), 'result is marked as overflow');
            s2t.deepEqual(merged, { 0: 'c', 20: 'y' }, 'the primitive takes 0, the source keeps 20');
            s2t.deepEqual(utils.merge(merged, 'd'), { 0: 'c', 20: 'y', 21: 'd' }, 'the next value lands after the highest index');
            s2t.end();
        });

        st.test('merges overflow object with multiple values into primitive', function (s2t) {
            // Create an overflow object via combine: 3 elements (indices 0-2) with limit 0
            var overflow = utils.combine(['b', 'c'], 'd', 0, false);
            s2t.ok(utils.isOverflow(overflow), 'overflow object is marked');
            var merged = utils.merge('a', overflow);
            s2t.deepEqual(merged, { 0: 'a', 1: 'b', 2: 'c', 3: 'd' }, 'shifts all source indices by 1');

            s2t.end();
        });

        st.test('merges regular object into primitive as array', function (s2t) {
            var obj = { foo: 'bar' };
            var merged = utils.merge('a', obj);
            s2t.deepEqual(merged, ['a', { foo: 'bar' }], 'creates array with primitive and object');

            s2t.end();
        });

        st.test('merges primitive into array that exceeds arrayLimit', function (s2t) {
            var arr = ['a', 'b', 'c'];
            var merged = utils.merge(arr, 'd', { arrayLimit: 1 });
            s2t.ok(utils.isOverflow(merged), 'result is marked as overflow');
            s2t.deepEqual(merged, { 0: 'a', 1: 'b', 2: 'c', 3: 'd' }, 'converts to overflow object with primitive appended');

            s2t.end();
        });

        st.test('merges array into primitive that exceeds arrayLimit', function (s2t) {
            var merged = utils.merge('a', ['b', 'c'], { arrayLimit: 1 });
            s2t.ok(utils.isOverflow(merged), 'result is marked as overflow');
            s2t.deepEqual(merged, { 0: 'a', 1: 'b', 2: 'c' }, 'converts to overflow object');

            s2t.end();
        });

        st.test('merges primitive into array at the arrayLimit boundary, consistently with combine', function (s2t) {
            var merged = utils.merge(['a'], 'b', { arrayLimit: 1 });
            s2t.ok(utils.isOverflow(merged), 'result is marked as overflow at the boundary');
            s2t.deepEqual(merged, { 0: 'a', 1: 'b' }, 'converts to overflow object instead of a length-2 array');

            s2t.end();
        });

        st.test('merges two arrays that exceed arrayLimit into an overflow object', function (s2t) {
            var merged = utils.merge(['a'], ['b'], { arrayLimit: 1 });
            s2t.ok(utils.isOverflow(merged), 'result is marked as overflow');
            s2t.deepEqual(merged, { 0: 'a', 1: 'b' }, 'array-into-array merge enforces arrayLimit like combine');

            s2t.end();
        });

        st.test('throws at the arrayLimit boundary when merging a primitive into an array with throwOnLimitExceeded', function (s2t) {
            s2t['throws'](
                function () { utils.merge(['a'], 'b', { arrayLimit: 1, throwOnLimitExceeded: true }); },
                new RangeError('Array limit exceeded. Only 1 element allowed in an array.'),
                'throws when the resulting length would exceed arrayLimit'
            );

            s2t.end();
        });

        st.test('throws when merging two arrays past arrayLimit with throwOnLimitExceeded', function (s2t) {
            s2t['throws'](
                function () { utils.merge(['a'], ['b'], { arrayLimit: 1, throwOnLimitExceeded: true }); },
                new RangeError('Array limit exceeded. Only 1 element allowed in an array.'),
                'array-into-array merge throws rather than silently exceeding arrayLimit'
            );
            s2t['throws'](
                function () { utils.merge(['a', 'b', 'c'], ['d', 'e', 'f'], { arrayLimit: 2, throwOnLimitExceeded: true }); },
                new RangeError('Array limit exceeded. Only 2 elements allowed in an array.'),
                'uses the plural message when arrayLimit is not 1'
            );

            s2t.end();
        });

        st.test('throws instead of merging primitive into over-limit array when throwOnLimitExceeded is set', function (s2t) {
            s2t['throws'](
                function () { utils.merge(['a', 'b', 'c'], 'd', { arrayLimit: 1, throwOnLimitExceeded: true }); },
                new RangeError('Array limit exceeded. Only 1 element allowed in an array.'),
                'throws rather than converting to an overflow object'
            );
            s2t['throws'](
                function () { utils.merge(['a', 'b', 'c'], 'd', { arrayLimit: 2, throwOnLimitExceeded: true }); },
                new RangeError('Array limit exceeded. Only 2 elements allowed in an array.'),
                'uses the plural message when arrayLimit is not 1'
            );

            s2t.end();
        });

        st.test('throws instead of merging array into primitive when throwOnLimitExceeded is set', function (s2t) {
            s2t['throws'](
                function () { utils.merge('a', ['b', 'c'], { arrayLimit: 1, throwOnLimitExceeded: true }); },
                new RangeError('Array limit exceeded. Only 1 element allowed in an array.'),
                'throws rather than converting to an overflow object'
            );
            s2t['throws'](
                function () { utils.merge('a', ['b', 'c', 'd'], { arrayLimit: 2, throwOnLimitExceeded: true }); },
                new RangeError('Array limit exceeded. Only 2 elements allowed in an array.'),
                'uses the plural message when arrayLimit is not 1'
            );

            s2t.end();
        });

        st.end();
    });

    t.test('counts a sparse array once per set of counts', { skip: typeof Proxy !== 'function' }, function (st) {
        var holeReads = 0;
        var sparse = [];
        sparse[9] = 'x';
        var target = new Proxy(sparse, {
            getOwnPropertyDescriptor: function (arr, key) {
                if (typeof key === 'string' && Number(key) < 9) {
                    holeReads += 1;
                }
                return Object.getOwnPropertyDescriptor(arr, key);
            }
        });
        var options = { arrayLimit: 10 };
        var counts = {};

        st.equal(utils.merge(target, 'a', options, null, counts), target, 'the first value is appended');
        st.equal(holeReads, 9, 'the first merge counts the array');

        holeReads = 0;
        utils.merge(utils.merge(utils.merge(target, 'b', options, null, counts), 'c', options, null, counts), 'd', options, null, counts);
        st.equal(holeReads, 0, 'later merges with the same counts do not visit its holes again');

        utils.merge(target, 'e', options, null, {});
        st.equal(holeReads, 9, 'new counts count the array again');

        st.deepEqual(sparse.slice(9), ['x', 'a', 'b', 'c', 'd', 'e'], 'every value is appended');

        st.end();
    });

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

    t.test('an empty array that is not concat-spreadable', { skip: !v.hasSymbols || typeof Symbol.isConcatSpreadable !== 'symbol' || [].concat(Object.defineProperty([], Symbol.isConcatSpreadable, { value: false })).length !== 1 }, function (st) {
        var unspreadable = [];
        unspreadable[Symbol.isConcatSpreadable] = false;

        var combined = utils.combine(unspreadable, 'b');
        st.equal(combined.length, 2, 'is kept as an element, not spread');
        st.equal(combined[0], unspreadable, 'is the first element');
        st.equal(combined[1], 'b', 'is followed by the primitive');

        st.end();
    });

    t.test('with arrayLimit', function (st) {
        st.test('under the limit', function (s2t) {
            var combined = utils.combine(['a', 'b'], 'c', 10, false);
            s2t.deepEqual(combined, ['a', 'b', 'c'], 'returns array when under limit');
            s2t.ok(Array.isArray(combined), 'result is an array');
            s2t.end();
        });

        st.test('exactly at the limit stays as array', function (s2t) {
            var combined = utils.combine(['a', 'b'], 'c', 3, false);
            s2t.deepEqual(combined, ['a', 'b', 'c'], 'stays as array when count equals limit');
            s2t.ok(Array.isArray(combined), 'result is an array');
            s2t.end();
        });

        st.test('over the limit', function (s2t) {
            var combined = utils.combine(['a', 'b', 'c'], 'd', 3, false);
            s2t.deepEqual(combined, { 0: 'a', 1: 'b', 2: 'c', 3: 'd' }, 'converts to object when over limit');
            s2t.notOk(Array.isArray(combined), 'result is not an array');
            s2t.end();
        });

        st.test('with arrayLimit 1', function (s2t) {
            var combined = utils.combine([], 'a', 1, false);
            s2t.deepEqual(combined, ['a'], 'stays as array when count equals limit');
            s2t.ok(Array.isArray(combined), 'result is an array');
            s2t.end();
        });

        st.test('with arrayLimit 0 converts single element to object', function (s2t) {
            var combined = utils.combine([], 'a', 0, false);
            s2t.deepEqual(combined, { 0: 'a' }, 'converts to object when count exceeds limit');
            s2t.notOk(Array.isArray(combined), 'result is not an array');
            s2t.end();
        });

        st.test('with arrayLimit 0 and two elements converts to object', function (s2t) {
            var combined = utils.combine(['a'], 'b', 0, false);
            s2t.deepEqual(combined, { 0: 'a', 1: 'b' }, 'converts to object when count exceeds limit');
            s2t.notOk(Array.isArray(combined), 'result is not an array');
            s2t.end();
        });

        st.test('with plainObjects option', function (s2t) {
            var combined = utils.combine(['a', 'b'], 'c', 1, true);
            var expected = { __proto__: null, 0: 'a', 1: 'b', 2: 'c' };
            s2t.deepEqual(combined, expected, 'converts to object with null prototype');
            s2t.equal(Object.getPrototypeOf(combined), null, 'result has null prototype when plainObjects is true');
            s2t.end();
        });

        st.end();
    });

    t.test('with throwOnLimitExceeded', function (st) {
        st.test('throws when concatenation exceeds the limit', function (s2t) {
            s2t['throws'](
                function () { utils.combine(['a', 'b', 'c'], 'd', 3, false, true); },
                new RangeError('Array limit exceeded. Only 3 elements allowed in an array.'),
                'throws instead of converting to an overflow object'
            );
            s2t['throws'](
                function () { utils.combine([], 'a', 0, false, true); },
                new RangeError('Array limit exceeded. Only 0 elements allowed in an array.'),
                'throws with the correct count at arrayLimit 0'
            );
            s2t.end();
        });

        st.test('throws when adding to an existing overflow object', function (s2t) {
            var overflow = utils.combine(['a', 'b'], 'c', 0, false);
            s2t.ok(utils.isOverflow(overflow), 'initial object is marked as overflow');

            s2t['throws'](
                function () { utils.combine(overflow, 'd', 0, false, true); },
                new RangeError('Array limit exceeded. Only 0 elements allowed in an array.'),
                'throws rather than appending to the overflow object'
            );
            s2t['throws'](
                function () { utils.combine(overflow, 'd', 1, false, true); },
                new RangeError('Array limit exceeded. Only 1 element allowed in an array.'),
                'uses the singular message at arrayLimit 1'
            );
            s2t.end();
        });

        st.test('does not throw when within the limit', function (s2t) {
            var combined = utils.combine(['a'], 'b', 5, false, true);
            s2t.deepEqual(combined, ['a', 'b'], 'returns the array unchanged when under the limit');
            s2t.end();
        });

        st.end();
    });

    t.test('with existing overflow object', function (st) {
        st.test('adds to existing overflow object at next index', function (s2t) {
            // Create overflow object first via combine: 3 elements (indices 0-2) with limit 0
            var overflow = utils.combine(['a', 'b'], 'c', 0, false);
            s2t.ok(utils.isOverflow(overflow), 'initial object is marked as overflow');

            var combined = utils.combine(overflow, 'd', 10, false);
            s2t.equal(combined, overflow, 'returns the same object (mutated)');
            s2t.deepEqual(combined, { 0: 'a', 1: 'b', 2: 'c', 3: 'd' }, 'adds value at next numeric index');
            s2t.end();
        });

        st.test('spreads an overflow object passed as the second argument', function (s2t) {
            var group = utils.combine([], ['b', 'c', 'd'], 2, false);
            s2t.ok(utils.isOverflow(group), 'the group is marked as overflow');

            var combined = utils.combine('a', group, 2, false);
            s2t.deepEqual(combined, { 0: 'a', 1: 'b', 2: 'c', 3: 'd' }, 'values follow a primitive at successive indices');
            s2t.ok(utils.isOverflow(combined), 'the result is marked as overflow');
            s2t.deepEqual(utils.combine(combined, 'e', 2, false), { 0: 'a', 1: 'b', 2: 'c', 3: 'd', 4: 'e' }, 'the next append continues after the last index');

            var afterArray = utils.combine(['x', 'y'], utils.combine([], ['b', 'c', 'd'], 2, false), 10, false);
            s2t.deepEqual(afterArray, { 0: 'x', 1: 'y', 2: 'b', 3: 'c', 4: 'd' }, 'values follow an array at successive indices');

            var both = utils.combine(utils.combine([], ['a', 'b', 'c'], 2, false), utils.combine([], ['d', 'e', 'f'], 2, false), 2, false);
            s2t.deepEqual(both, { 0: 'a', 1: 'b', 2: 'c', 3: 'd', 4: 'e', 5: 'f' }, 'values follow an overflow object at successive indices');
            s2t.end();
        });

        st.test('does not treat plain object with numeric keys as overflow', function (s2t) {
            var plainObj = { 0: 'a', 1: 'b' };
            s2t.notOk(utils.isOverflow(plainObj), 'plain object is not marked as overflow');

            // combine treats this as a regular value, not an overflow object to append to
            var combined = utils.combine(plainObj, 'c', 10, false);
            s2t.deepEqual(combined, [{ 0: 'a', 1: 'b' }, 'c'], 'concatenates as regular values');
            s2t.end();
        });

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

    t.test('formats', function (st) {
        st.equal(utils.decode('a+b', null, 'utf-8', 'value', 'RFC3986'), 'a+b', 'RFC3986 keeps + without an escape');
        st.equal(utils.decode('a+%20b', null, 'utf-8', 'value', 'RFC3986'), 'a+ b', 'RFC3986 keeps + with an escape');
        st.equal(utils.decode('a+%', null, 'utf-8', 'value', 'RFC3986'), 'a+%', 'RFC3986 keeps + when the escape is malformed');
        st.equal(utils.decode('%E9+x', null, 'iso-8859-1', 'value', 'RFC3986'), 'é+x', 'RFC3986 keeps + in iso-8859-1');
        st.equal(utils.decode(new String('a+b'), null, 'utf-8', 'value', 'RFC3986'), 'a+b', 'RFC3986 decodes a boxed string to a primitive');
        st['throws'](
            function () { utils.decode(['a'], null, 'utf-8', 'value', 'RFC3986'); },
            TypeError,
            'RFC3986: an array is not a string'
        );

        st.equal(utils.decode('a+%20b', null, 'utf-8', 'value', 'RFC1738'), 'a  b', 'RFC1738 decodes + to a space');
        st.equal(utils.decode('a+%20b', null, 'utf-8', 'value', 'WHATWG'), 'a  b', 'WHATWG decodes + to a space');

        st.end();
    });

    t.test('non-strings', function (st) {
        forEach(v.nullPrimitives, function (nullish) {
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
    forEach(v.nullPrimitives, function (nullish) {
        t['throws'](
            function () { utils.encode(nullish); },
            TypeError,
            inspect(nullish) + ' is not a string'
        );
    });

    t.equal(utils.encode(''), '', 'empty string returns itself');
    t.deepEqual(utils.encode([]), [], 'empty array returns itself');
    t.equal(utils.encode({ length: 0 }), '%5Bobject%20Object%5D', 'empty non-array arraylike is coerced and encoded');

    var cyclic = ['a', { toString: 'x' }];
    cyclic[cyclic.length] = cyclic;
    t.equal(utils.encode(cyclic), 'a%2C%5Bobject%20Object%5D%2C', 'a cyclic array is joined with its cycle as empty');

    t.test('symbols', { skip: !v.hasSymbols }, function (st) {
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
            RFC3986: common + '%28%29%2A' + tail + '~%7F',
            WHATWG: common + '%28%29*' + tail + '%7E%7F'
        };

        var unreserved = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-._';
        var prefixLengths = [0, 2, 13, 14, 15, 29, 30, 31, 32, 33, 65];

        forEach([undefined, 'RFC1738', 'RFC3986', 'WHATWG'], function (format) {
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
        utils.encode('~*()', null, null, null, 'WHATWG'),
        '%7E*%28%29',
        'encodes `~` and parens, but not `*`, in WHATWG'
    );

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
        var formatNames = [undefined, 'RFC1738', 'RFC3986', 'WHATWG'];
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
    forEach(v.primitives, function (primitive) {
        t.equal(utils.isPrimitive(primitive), true, inspect(primitive) + ' is a primitive');
    });

    forEach(v.objects.concat(function () {}, [], /a/g), function (nonPrimitive) {
        t.equal(utils.isPrimitive(nonPrimitive), false, inspect(nonPrimitive) + ' is not a primitive');
    });

    t.end();
});

test('isRegExp()', function (t) {
    t.equal(utils.isRegExp(/a/g), true, 'RegExp is a RegExp');
    t.equal(utils.isRegExp(new RegExp('a', 'g')), true, 'new RegExp is a RegExp');
    t.equal(utils.isRegExp(new Date()), false, 'Date is not a RegExp');

    forEach(v.primitives, function (primitive) {
        t.equal(utils.isRegExp(primitive), false, inspect(primitive) + ' is not a RegExp');
    });

    t.end();
});
