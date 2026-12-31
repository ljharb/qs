'use strict';

var test = require('tape');
var forEach = require('for-each');
var hasPropertyDescriptors = require('has-property-descriptors')();
var iconv = require('iconv-lite');
var mockProperty = require('mock-property');
var hasOverrideMistake = require('has-override-mistake')();
var SaferBuffer = require('safer-buffer').Buffer;
var v = require('es-value-fixtures');
var inspect = require('object-inspect');
var emptyTestCases = require('./empty-keys-cases').emptyTestCases;
var hasProto = require('has-proto')();

var qs = require('../');
var utils = require('../lib/utils');

var characterizeParse = function characterizeParse(st, input, opts, expected, label) {
    var result;
    st.doesNotThrow(function () { result = qs.parse(input, opts); }, label + ': does not throw');
    st.deepEqual(result, expected, label + ': parses to the current lenient output');
};

test('parse()', function (t) {
    t.test('parses a simple string', function (st) {
        st.deepEqual(qs.parse('0=foo'), { 0: 'foo' });
        st.deepEqual(qs.parse('foo=c++'), { foo: 'c  ' });
        st.deepEqual(qs.parse('a[>=]=23'), { a: { '>=': '23' } });
        st.deepEqual(qs.parse('a[<=>]==23'), { a: { '<=>': '=23' } });
        st.deepEqual(qs.parse('a[==]=23'), { a: { '==': '23' } });
        st.deepEqual(qs.parse('a%5B>=%5D=23'), { a: { '>=': '23' } });
        st.deepEqual(qs.parse('a[b=c]=d'), { a: { 'b=c': 'd' } });
        st.deepEqual(qs.parse('a[b]=c]=d'), { a: { b: 'c]=d' } });
        st.deepEqual(qs.parse('a[b]=c[d]=e'), { a: { b: 'c[d]=e' } });
        st.deepEqual(qs.parse('foo', { strictNullHandling: true }), { foo: null });
        st.deepEqual(qs.parse('foo'), { foo: '' });
        st.deepEqual(qs.parse('foo='), { foo: '' });
        st.deepEqual(qs.parse('foo=bar'), { foo: 'bar' });
        st.deepEqual(qs.parse(' foo = bar = baz '), { ' foo ': ' bar = baz ' });
        st.deepEqual(qs.parse('foo=bar=baz'), { foo: 'bar=baz' });
        st.deepEqual(qs.parse('foo=bar&bar=baz'), { foo: 'bar', bar: 'baz' });
        st.deepEqual(qs.parse('foo2=bar2&baz2='), { foo2: 'bar2', baz2: '' });
        st.deepEqual(qs.parse('foo=bar&baz', { strictNullHandling: true }), { foo: 'bar', baz: null });
        st.deepEqual(qs.parse('foo=bar&baz'), { foo: 'bar', baz: '' });
        st.deepEqual(qs.parse('cht=p3&chd=t:60,40&chs=250x100&chl=Hello|World'), {
            cht: 'p3',
            chd: 't:60,40',
            chs: '250x100',
            chl: 'Hello|World'
        });
        st.end();
    });

    t.test('decodes `+` to a space in keys and values', function (st) {
        st.deepEqual(qs.parse('a+b=c+d'), { 'a b': 'c d' }, 'without an escape');
        st.deepEqual(qs.parse('a+b%21=c+d%2Be'), { 'a b!': 'c d+e' }, 'with an escape');
        st.deepEqual(qs.parse('a+b=c+%E9', { charset: 'iso-8859-1' }), { 'a b': 'c é' }, 'in iso-8859-1');
        st.deepEqual(qs.parse('a+b', { strictNullHandling: true }), { 'a b': null }, 'in a key without a value');

        st.end();
    });

    t.test('comma: false', function (st) {
        st.deepEqual(qs.parse('a[]=b&a[]=c'), { a: ['b', 'c'] });
        st.deepEqual(qs.parse('a[0]=b&a[1]=c'), { a: ['b', 'c'] });
        st.deepEqual(qs.parse('a=b,c'), { a: 'b,c' });
        st.deepEqual(qs.parse('a=b&a=c'), { a: ['b', 'c'] });
        st.end();
    });

    t.test('comma: true', function (st) {
        st.deepEqual(qs.parse('a[]=b&a[]=c', { comma: true }), { a: ['b', 'c'] });
        st.deepEqual(qs.parse('a[0]=b&a[1]=c', { comma: true }), { a: ['b', 'c'] });
        st.deepEqual(qs.parse('a=b,c', { comma: true }), { a: ['b', 'c'] });
        st.deepEqual(qs.parse('a=b&a=c', { comma: true }), { a: ['b', 'c'] });
        st.end();
    });

    t.test('comma: `[]=` in a value does not wrap the value in an extra array', function (st) {
        st.deepEqual(qs.parse('a[b]=1,2,3[]=x', { comma: true }), { a: { b: ['1', '2', '3[]=x'] } });
        st.deepEqual(qs.parse('a[b]=1,2[]=3', { comma: true }), { a: { b: ['1', '2[]=3'] } });
        st.deepEqual(qs.parse('a[]=1,2,3', { comma: true }), { a: [['1', '2', '3']] });
        st.end();
    });

    t.test('allows enabling dot notation', function (st) {
        st.deepEqual(qs.parse('a.b=c'), { 'a.b': 'c' });
        st.deepEqual(qs.parse('a.b=c', { allowDots: true }), { a: { b: 'c' } });

        // a literal dot inside a bracket segment must not be rewritten by allowDots (#617)
        st.deepEqual(
            qs.parse('outer[a.b]=1', { allowDots: true }),
            { outer: { 'a.b': '1' } },
            'a dot inside brackets stays part of the key when allowDots is true'
        );
        st.deepEqual(
            qs.parse('outer[a.b]=1', { allowDots: true }),
            qs.parse('outer[a.b]=1', { allowDots: false }),
            'allowDots does not change how a bracket segment containing a dot is parsed'
        );
        st.deepEqual(
            qs.parse('a].b=c', { allowDots: true }),
            { 'a]': { b: 'c' } },
            'a stray close bracket does not stop a later dot from being converted'
        );
        st.deepEqual(
            qs.parse('a]].b[c.d]=e', { allowDots: true }),
            { 'a]]': { b: { 'c.d': 'e' } } },
            'stray close brackets do not unbalance a later bracket segment'
        );

        st.end();
    });

    t.test('decode dot keys with case-insensitive percent escapes', function (st) {
        var input = 'name%252eobj.first%252ename=John&name%252Eobj.last%252Ename=Doe';
        st.deepEqual(
            qs.parse(input, { decodeDotInKeys: true }),
            { 'name.obj': { 'first.name': 'John', 'last.name': 'Doe' } },
            'lowercase and uppercase escapes decode in both parent and child keys'
        );
        st.deepEqual(
            qs.parse(input, { allowDots: true, decodeDotInKeys: false }),
            { 'name%2eobj': { 'first%2ename': 'John' }, 'name%2Eobj': { 'last%2Ename': 'Doe' } },
            'escaped dots remain unchanged when decoding is disabled'
        );
        st.end();
    });

    t.test('decode dot keys correctly', function (st) {
        st.deepEqual(
            qs.parse('name%252Eobj.first=John&name%252Eobj.last=Doe', { allowDots: false, decodeDotInKeys: false }),
            { 'name%2Eobj.first': 'John', 'name%2Eobj.last': 'Doe' },
            'with allowDots false and decodeDotInKeys false'
        );
        st.deepEqual(
            qs.parse('name.obj.first=John&name.obj.last=Doe', { allowDots: true, decodeDotInKeys: false }),
            { name: { obj: { first: 'John', last: 'Doe' } } },
            'with allowDots false and decodeDotInKeys false'
        );
        st.deepEqual(
            qs.parse('name%252Eobj.first=John&name%252Eobj.last=Doe', { allowDots: true, decodeDotInKeys: false }),
            { 'name%2Eobj': { first: 'John', last: 'Doe' } },
            'with allowDots true and decodeDotInKeys false'
        );
        st.deepEqual(
            qs.parse('name%252Eobj.first=John&name%252Eobj.last=Doe', { allowDots: true, decodeDotInKeys: true }),
            { 'name.obj': { first: 'John', last: 'Doe' } },
            'with allowDots true and decodeDotInKeys true'
        );

        st.deepEqual(
            qs.parse(
                'name%252Eobj%252Esubobject.first%252Egodly%252Ename=John&name%252Eobj%252Esubobject.last=Doe',
                { allowDots: false, decodeDotInKeys: false }
            ),
            { 'name%2Eobj%2Esubobject.first%2Egodly%2Ename': 'John', 'name%2Eobj%2Esubobject.last': 'Doe' },
            'with allowDots false and decodeDotInKeys false'
        );
        st.deepEqual(
            qs.parse(
                'name.obj.subobject.first.godly.name=John&name.obj.subobject.last=Doe',
                { allowDots: true, decodeDotInKeys: false }
            ),
            { name: { obj: { subobject: { first: { godly: { name: 'John' } }, last: 'Doe' } } } },
            'with allowDots true and decodeDotInKeys false'
        );
        st.deepEqual(
            qs.parse(
                'name%252Eobj%252Esubobject.first%252Egodly%252Ename=John&name%252Eobj%252Esubobject.last=Doe',
                { allowDots: true, decodeDotInKeys: true }
            ),
            { 'name.obj.subobject': { 'first.godly.name': 'John', last: 'Doe' } },
            'with allowDots true and decodeDotInKeys true'
        );
        st.deepEqual(
            qs.parse('name%252Eobj.first=John&name%252Eobj.last=Doe'),
            { 'name%2Eobj.first': 'John', 'name%2Eobj.last': 'Doe' },
            'with allowDots and decodeDotInKeys undefined'
        );

        st.end();
    });

    t.test('decodes dot in key of object, and allow enabling dot notation when decodeDotInKeys is set to true and allowDots is undefined', function (st) {
        st.deepEqual(
            qs.parse(
                'name%252Eobj%252Esubobject.first%252Egodly%252Ename=John&name%252Eobj%252Esubobject.last=Doe',
                { decodeDotInKeys: true }
            ),
            { 'name.obj.subobject': { 'first.godly.name': 'John', last: 'Doe' } },
            'with allowDots undefined and decodeDotInKeys true'
        );

        st.end();
    });

    t.test('explicit allowDots false takes precedence over decodeDotInKeys', function (st) {
        st.deepEqual(
            qs.parse('name%252Eobj.first=John', { allowDots: false, decodeDotInKeys: true }),
            { 'name.obj.first': 'John' }
        );

        st.end();
    });

    t.test('throws when decodeDotInKeys is not of type boolean', function (st) {
        st['throws'](
            function () { qs.parse('foo[]&bar=baz', { decodeDotInKeys: 'foobar' }); },
            TypeError
        );

        st['throws'](
            function () { qs.parse('foo[]&bar=baz', { decodeDotInKeys: 0 }); },
            TypeError
        );
        st['throws'](
            function () { qs.parse('foo[]&bar=baz', { decodeDotInKeys: NaN }); },
            TypeError
        );

        st['throws'](
            function () { qs.parse('foo[]&bar=baz', { decodeDotInKeys: null }); },
            TypeError
        );

        st.end();
    });

    t.test('`decodeBracketsInKeys` option (#513)', function (st) {
        var options = { decodeBracketsInKeys: true };
        st.deepEqual(qs.parse('a%5Bb%255Bc%255D%5D=d', options), { a: { 'b[c]': 'd' } }, 'escaped brackets in nested key content');
        st.deepEqual(qs.parse('a%255Bb%255D=c', options), { 'a[b]': 'c' }, 'escaped brackets in a top-level key');
        st.deepEqual(qs.parse('a[b%255Bc%255D]=d', options), { a: { 'b[c]': 'd' } }, 'escaped brackets with literal structural brackets');
        st.deepEqual(qs.parse('a%2525b=c', options), { 'a%b': 'c' }, 'an escaped percent sign');
        st.deepEqual(qs.parse('a%5Bb%255bc%255d%5D=d', options), { a: { 'b[c]': 'd' } }, 'lowercase escapes');
        st.deepEqual(qs.parse('a%253Fb=c', options), { 'a%3Fb': 'c' }, 'other escapes are left alone');
        st.deepEqual(
            qs.parse('buttons%5Bcommands%7C%7B%22orders%22%3A%255B%2247441%22%255D%7D%5D=Unisci%20ordini', options),
            { buttons: { 'commands|{"orders":["47441"]}': 'Unisci ordini' } },
            'the example from #513'
        );
        st.deepEqual(qs.parse('a%255B0%255D=b', options), { 'a[0]': 'b' }, 'an escaped index is a literal key, not an array index');

        st['throws'](
            function () { qs.parse('a=b', { decodeBracketsInKeys: 'yes' }); },
            new TypeError('`decodeBracketsInKeys` option can only be `true` or `false`, when provided'),
            'throws on a non-boolean'
        );

        st.end();
    });

    t.test('allows empty arrays in obj values', function (st) {
        st.deepEqual(qs.parse('foo[]&bar=baz', { allowEmptyArrays: true }), { foo: [], bar: 'baz' });
        st.deepEqual(qs.parse('foo[]&bar=baz', { allowEmptyArrays: false }), { foo: [''], bar: 'baz' });

        st.end();
    });

    t.test('throws when allowEmptyArrays is not of type boolean', function (st) {
        st['throws'](
            function () { qs.parse('foo[]&bar=baz', { allowEmptyArrays: 'foobar' }); },
            TypeError
        );

        st['throws'](
            function () { qs.parse('foo[]&bar=baz', { allowEmptyArrays: 0 }); },
            TypeError
        );
        st['throws'](
            function () { qs.parse('foo[]&bar=baz', { allowEmptyArrays: NaN }); },
            TypeError
        );

        st['throws'](
            function () { qs.parse('foo[]&bar=baz', { allowEmptyArrays: null }); },
            TypeError
        );

        st.end();
    });

    t.test('allowEmptyArrays + strictNullHandling', function (st) {
        st.deepEqual(
            qs.parse('testEmptyArray[]', { strictNullHandling: true, allowEmptyArrays: true }),
            { testEmptyArray: [] }
        );

        st.end();
    });

    t.test('strictEmptyHandling + emptyValue', function (st) {
        st.deepEqual(qs.parse('foo&bar=', { strictEmptyHandling: true, emptyValue: true }), { foo: true, bar: '' }, 'a key without a value gets `emptyValue`');
        st.deepEqual(qs.parse('foo&bar=', { strictEmptyHandling: true, emptyValue: 'x' }), { foo: 'x', bar: '' }, 'a string `emptyValue`');
        st.deepEqual(qs.parse('foo&bar=', { strictEmptyHandling: true }), { foo: null, bar: '' }, '`emptyValue` defaults to `null`');
        st.deepEqual(qs.parse('foo&bar=', { emptyValue: true }), { foo: '', bar: '' }, '`emptyValue` without `strictEmptyHandling` does nothing');
        st.deepEqual(qs.parse('foo', { strictNullHandling: true, emptyValue: null }), { foo: null }, '`strictNullHandling` allows a `null` `emptyValue`');
        st.deepEqual(
            qs.parse('a[]=b&a[]&a[]=c&a[c]', { strictEmptyHandling: true, emptyValue: true }),
            { a: { 0: 'b', 1: true, 2: 'c', c: true } },
            'in arrays and nested keys'
        );
        st.deepEqual(
            qs.parse('a[]&b[]=', { strictEmptyHandling: true, emptyValue: 'x', allowEmptyArrays: true }),
            { a: [], b: [] },
            'with allowEmptyArrays, a key without a value is an empty array'
        );

        st.end();
    });

    t.test('throws on invalid strictEmptyHandling or emptyValue options', function (st) {
        forEach([1, 'true', null], function (strictEmptyHandling) {
            st['throws'](
                function () { qs.parse('a', { strictEmptyHandling: strictEmptyHandling }); },
                new TypeError('`strictEmptyHandling` option can only be `true` or `false`, when provided'),
                'strictEmptyHandling: ' + inspect(strictEmptyHandling)
            );
        });
        forEach(['', true, 0], function (emptyValue) {
            st['throws'](
                function () { qs.parse('a', { strictNullHandling: true, emptyValue: emptyValue }); },
                new TypeError('`strictNullHandling` requires `emptyValue` to be `null`, when provided'),
                'strictNullHandling with emptyValue: ' + inspect(emptyValue)
            );
        });

        st.end();
    });

    t.test('ignores a `strictNullHandling` that is not a boolean', function (st) {
        forEach([1, 'true', {}], function (strictNullHandling) {
            st.deepEqual(
                qs.parse('a&b=', { strictNullHandling: strictNullHandling }),
                { a: '', b: '' },
                inspect(strictNullHandling)
            );
        });

        st.end();
    });

    t.deepEqual(qs.parse('a[b]=c'), { a: { b: 'c' } }, 'parses a single nested string');
    t.deepEqual(qs.parse('a[b][c]=d'), { a: { b: { c: 'd' } } }, 'parses a double nested string');
    t.deepEqual(
        qs.parse('a[b][c][d][e][f][g][h]=i'),
        { a: { b: { c: { d: { e: { f: { '[g][h]': 'i' } } } } } } },
        'defaults to a depth of 5'
    );

    t.test('only parses one level when depth = 1', function (st) {
        st.deepEqual(qs.parse('a[b][c]=d', { depth: 1 }), { a: { b: { '[c]': 'd' } } });
        st.deepEqual(qs.parse('a[b][c][d]=e', { depth: 1 }), { a: { b: { '[c][d]': 'e' } } });
        st.end();
    });

    t.test('uses original key when depth = 0', function (st) {
        st.deepEqual(qs.parse('a[0]=b&a[1]=c', { depth: 0 }), { 'a[0]': 'b', 'a[1]': 'c' });
        st.deepEqual(qs.parse('a[0][0]=b&a[0][1]=c&a[1]=d&e=2', { depth: 0 }), { 'a[0][0]': 'b', 'a[0][1]': 'c', 'a[1]': 'd', e: '2' });
        st.deepEqual(qs.parse('a.b=c', { depth: 0, allowDots: true }), { 'a[b]': 'c' }, 'normalizes dots before applying depth-0 behavior');
        st.deepEqual(qs.parse('toString=foo', { depth: 0 }), {}, 'respects prototype guard at depth 0');
        st.deepEqual(qs.parse('toString=foo', { depth: 0, allowPrototypes: true }), { toString: 'foo' }, 'allows prototypes at depth 0 when enabled');
        st.end();
    });

    t.test('ignores prototype keys when depth = 0 and allowPrototypes is false', function (st) {
        st.deepEqual(qs.parse('toString=foo', { depth: 0 }), {});
        st.deepEqual(qs.parse('hasOwnProperty=bar', { depth: 0 }), {});
        st.deepEqual(qs.parse('toString=foo&a=b', { depth: 0 }), { a: 'b' });
        st.end();
    });

    t.test('ignores bracket-wrapped prototype keys when depth = 0 and allowPrototypes is false', function (st) {
        st.deepEqual(qs.parse('[toString]=foo', { depth: 0 }), {}, 'the stored key is the bracket content');
        st.deepEqual(qs.parse('[hasOwnProperty]=bar', { depth: 0 }), {});
        st.deepEqual(qs.parse('%5BhasOwnProperty%5D=bar', { depth: 0 }), {}, 'percent-encoded brackets');
        st.deepEqual(qs.parse('[toString]=foo&a=b', { depth: 0 }), { a: 'b' });
        st.deepEqual(qs.parse('[toString]=foo', { depth: false }), {}, 'depth: false');
        st.deepEqual(qs.parse('.toString=foo', { depth: 0, allowDots: true }), {}, 'a leading dot becomes a bracket group');
        st.deepEqual(qs.parse('[a]=b&[toString]=foo', { depth: 0 }), { a: 'b' }, 'other bracket-wrapped keys still strip their brackets');
        st.end();
    });

    t.test('allows prototype keys when depth = 0 and allowPrototypes is true', function (st) {
        st.deepEqual(qs.parse('toString=foo', { depth: 0, allowPrototypes: true }), { toString: 'foo' });
        st.deepEqual(qs.parse('[toString]=foo', { depth: 0, allowPrototypes: true }), { toString: 'foo' });
        st.end();
    });

    t.test('keeps bracket-wrapped prototype keys when depth = 0 and plainObjects is true', function (st) {
        var result = qs.parse('[toString]=foo', { depth: 0, plainObjects: true });
        st.deepEqual(result, { __proto__: null, toString: 'foo' });
        st.equal(Object.getPrototypeOf(result), null);
        st.end();
    });

    t.test('strips one wrapping bracket pair from the key when depth = 0', function (st) {
        st.deepEqual(qs.parse('[a]=b', { depth: 0 }), { a: 'b' });
        st.deepEqual(qs.parse('[[toString]]=foo', { depth: 0 }), { '[toString]': 'foo' }, 'only the outer pair is stripped');
        st.deepEqual(qs.parse('x[toString]=foo', { depth: 0 }), { 'x[toString]': 'foo' }, 'a key with a parent stays literal');
        st.end();
    });

    t.test('uses original key when depth = false', function (st) {
        st.deepEqual(qs.parse('a[0]=b&a[1]=c', { depth: false }), { 'a[0]': 'b', 'a[1]': 'c' });
        st.deepEqual(qs.parse('a[0][0]=b&a[0][1]=c&a[1]=d&e=2', { depth: false }), { 'a[0][0]': 'b', 'a[0][1]': 'c', 'a[1]': 'd', e: '2' });
        st.end();
    });

    t.deepEqual(qs.parse('a=b&a=c'), { a: ['b', 'c'] }, 'parses a simple array');

    t.test('parses an explicit array', function (st) {
        st.deepEqual(qs.parse('a[]=b'), { a: ['b'] });
        st.deepEqual(qs.parse('a[]=b&a[]=c'), { a: ['b', 'c'] });
        st.deepEqual(qs.parse('a[]=b&a[]=c&a[]=d'), { a: ['b', 'c', 'd'] });
        st.end();
    });

    t.test('parses a mix of simple and explicit arrays', function (st) {
        st.deepEqual(qs.parse('a=b&a[]=c'), { a: ['b', 'c'] });
        st.deepEqual(qs.parse('a[]=b&a=c'), { a: ['b', 'c'] });
        st.deepEqual(qs.parse('a[0]=b&a=c'), { a: ['b', 'c'] });
        st.deepEqual(qs.parse('a=b&a[0]=c'), { a: ['b', 'c'] });

        st.deepEqual(qs.parse('a[1]=b&a=c', { arrayLimit: 20 }), { a: ['b', 'c'] });
        st.deepEqual(qs.parse('a[]=b&a=c', { arrayLimit: 0 }), { a: { 0: 'b', 1: 'c' } });
        st.deepEqual(qs.parse('a[]=b&a=c'), { a: ['b', 'c'] });

        st.deepEqual(qs.parse('a=b&a[1]=c', { arrayLimit: 20 }), { a: ['b', 'c'] });
        st.deepEqual(qs.parse('a=b&a[]=c', { arrayLimit: 0 }), { a: { 0: 'b', 1: 'c' } });
        st.deepEqual(qs.parse('a=b&a[]=c'), { a: ['b', 'c'] });

        st.end();
    });

    t.test('parses a nested array', function (st) {
        st.deepEqual(qs.parse('a[b][]=c&a[b][]=d'), { a: { b: ['c', 'd'] } });
        st.deepEqual(qs.parse('a[>=]=25'), { a: { '>=': '25' } });
        st.end();
    });

    t.test('parses keys with literal [] inside a bracket group (#493)', function (st) {
        // A bracket pair inside a bracket group should be treated literally as part of the key
        st.deepEqual(
            qs.parse('search[withbracket[]]=foobar'),
            { search: { 'withbracket[]': 'foobar' } },
            'treats inner [] literally when inside a bracket group'
        );

        // Single-level variant
        st.deepEqual(
            qs.parse('a[b[]]=c'),
            { a: { 'b[]': 'c' } },
            'keeps "b[]" as a literal key'
        );

        st.deepEqual(
            qs.parse({ 'a[b[]]': 'c' }),
            { a: { 'b[]': 'c' } },
            'keeps "b[]" as a literal key with object input'
        );

        // Nested with an array push on the outer level
        st.deepEqual(
            qs.parse('list[][x[]]=y'),
            { list: [{ 'x[]': 'y' }] },
            'preserves inner [] while still treating outer [] as array push'
        );

        // Multiple nested bracket pairs: inner [] remains literal as part of the key
        st.deepEqual(
            qs.parse('a[b[c[]]]=d'),
            { a: { 'b[c[]]': 'd' } },
            'treats "b[c[]]" as a literal key inside the bracket group'
        );

        // Depth limits with literal brackets: preserve inner [] while limiting bracket-group parsing
        st.deepEqual(
            qs.parse('a[b[c[]]][d]=e', { depth: 1 }),
            { a: { 'b[c[]]': { '[d]': 'e' } } },
            'respects depth: 1 and preserves literal inner [] in the parsed key'
        );

        // Unterminated inner bracket group is wrapped as a literal remainder segment
        st.deepEqual(
            qs.parse('a[[]b=c'),
            { a: { '[[]b': 'c' } },
            'handles unterminated inner bracket groups without throwing'
        );

        st.end();
    });

    t.test('currently parses unbalanced bracket keys after a parent leniently to literal segments (issue #558)', function (st) {
        characterizeParse(st, 'a[bc=v', undefined, { a: { '[bc': 'v' } }, 'unclosed group after a parent');
        characterizeParse(st, 'a[=v', undefined, { a: { '[': 'v' } }, 'bare unclosed bracket after a parent');
        characterizeParse(st, 'a[b][c=v', undefined, { a: { b: { '[c': 'v' } } }, 'unclosed group after a valid one');
        characterizeParse(st, 'a[b]c[d=v', undefined, { a: { b: { '[d': 'v' } } }, 'unclosed group after text following a valid one');
        characterizeParse(st, 'filters[customtags:Env: Prod=v', undefined, { filters: { '[customtags:Env: Prod': 'v' } }, 'the issue #558 reproduction');
        characterizeParse(st, '][a=v', undefined, { ']': { '[a': 'v' } }, 'stray close bracket before an unclosed group');
        characterizeParse(st, 'a][b=v', undefined, { 'a]': { '[b': 'v' } }, 'stray close bracket inside the parent');
        st.end();
    });

    t.test('currently parses unbalanced bracket keys containing inner brackets leniently (issue #558)', function (st) {
        characterizeParse(st, 'a[b[c=v', undefined, { a: { '[b[c': 'v' } }, 'unclosed group containing an inner bracket');
        characterizeParse(st, 'a[b[c]=v', undefined, { a: { '[b[c]': 'v' } }, 'unbalanced group with an inner bracket and one close');
        characterizeParse(st, 'a[b][c[d=v', undefined, { a: { b: { '[c[d': 'v' } } }, 'unclosed inner-bracket group after a valid one');
        st.end();
    });

    t.test('currently parses bracket-prefixed unbalanced keys leniently (issue #558)', function (st) {
        characterizeParse(st, '[abc=v', undefined, { '[abc': 'v' }, 'key starting with an unclosed bracket');
        characterizeParse(st, '[[]b=v', undefined, { '[[]b': 'v' }, 'key starting with an unbalanced bracket group');
        st.end();
    });

    t.test('lenient unbalanced-bracket handling currently depends on the depth option (issue #558)', function (st) {
        characterizeParse(st, 'a[b]c[d]e[f=v', { depth: 5 }, { a: { b: { d: { '[f': 'v' } } } }, 'consumes groups up to the depth budget then keeps the unclosed remainder literal');
        characterizeParse(st, 'a[b]c[d]e[f=v', { depth: 1 }, { a: { b: { '[d]e[f': 'v' } } }, 'a lower depth keeps more of the unclosed remainder literal');
        characterizeParse(st, 'a[bc=v', { depth: 0 }, { 'a[bc': 'v' }, 'depth 0 keeps the entire key literal');
        st.end();
    });

    t.test('currently parses an allowDots key with a trailing unclosed bracket leniently (issue #558)', function (st) {
        characterizeParse(st, 'a.b[c=v', { allowDots: true }, { a: { b: { '[c': 'v' } } }, 'allowDots expands the dot then keeps the unclosed bracket literal');
        st.end();
    });

    t.test('valid and stray-close bracket keys are unaffected by unbalanced-bracket handling', function (st) {
        characterizeParse(st, 'a]b=v', undefined, { 'a]b': 'v' }, 'stray close bracket with no open bracket stays a flat key');
        characterizeParse(st, 'a[b]extra=v', undefined, { a: { b: 'v' } }, 'text after a balanced group is ignored');
        st.end();
    });

    t.test('currently moves the key/value split to a later `]=` when the first `=` comes before any bracket group', function (st) {
        characterizeParse(st, 'a=b[c]=d', undefined, { 'a=b': { c: 'd' } }, 'literal brackets after the first `=`');
        characterizeParse(st, 'a=%5Bx]=1', undefined, { 'a=': { x: '1' } }, 'a literal `]=` after encoded brackets');
        characterizeParse(st, 'a%5Bk=v]=w', { delimiter: '[' }, { a: '', 'k=v]': 'w' }, 'an encoded bracket that splits as the delimiter');
        st.end();
    });

    t.test('splits on the first `=` when encoded brackets come after it', function (st) {
        st.deepEqual(qs.parse('q=%5B1%5D=2'), { q: '[1]=2' }, 'encoded brackets after the first `=`');
        st.deepEqual(qs.parse('role=guest%5Bx%5Dy%5D=z'), { role: 'guest[x]y]=z' }, 'a group that opens after the first `=`');
        st.deepEqual(qs.parse('role=guest%5D=admin'), { role: 'guest]=admin' }, 'encoded `]=` with no bracket group at all');
        st.deepEqual(qs.parse('q=x%5B%5D=1'), { q: 'x[]=1' }, 'an encoded `[]=` in the value does not make the key an array');
        st.deepEqual(qs.parse('next=/search?filter%5Bname%5D=x'), { next: '/search?filter[name]=x' }, 'a URL with a bracketed parameter as the value');
        st.deepEqual(qs.parse('a=%5Bx%5D=1&b=%5By%5D=2'), { a: '[x]=1', b: '[y]=2' }, 'more than one such parameter');
        st.end();
    });

    t.test('allows to specify array indices', function (st) {
        st.deepEqual(qs.parse('a[1]=c&a[0]=b&a[2]=d'), { a: ['b', 'c', 'd'] });
        st.deepEqual(qs.parse('a[1]=c&a[0]=b'), { a: ['b', 'c'] });
        st.deepEqual(qs.parse('a[1]=c', { arrayLimit: 20 }), { a: ['c'] });
        st.deepEqual(qs.parse('a[1]=c', { arrayLimit: 0 }), { a: { 1: 'c' } });
        st.deepEqual(qs.parse('a[1]=c'), { a: ['c'] });
        st.end();
    });

    t.test('limits specific array indices to arrayLimit', function (st) {
        st.deepEqual(qs.parse('a[19]=a', { arrayLimit: 20 }), { a: ['a'] });
        st.deepEqual(qs.parse('a[20]=a', { arrayLimit: 20 }), { a: { 20: 'a' } });

        st.deepEqual(qs.parse('a[19]=a'), { a: ['a'] });
        st.deepEqual(qs.parse('a[20]=a'), { a: { 20: 'a' } });
        st.end();
    });

    t.deepEqual(qs.parse('a[12b]=c'), { a: { '12b': 'c' } }, 'supports keys that begin with a number');

    t.test('supports encoded = signs', function (st) {
        st.deepEqual(qs.parse('he%3Dllo=th%3Dere'), { 'he=llo': 'th=ere' });
        st.end();
    });

    t.test('is ok with url encoded strings', function (st) {
        st.deepEqual(qs.parse('a[b%20c]=d'), { a: { 'b c': 'd' } });
        st.deepEqual(qs.parse('a[b]=c%20d'), { a: { b: 'c d' } });
        st.end();
    });

    t.test('allows brackets in the value', function (st) {
        st.deepEqual(qs.parse('pets=["tobi"]'), { pets: '["tobi"]' });
        st.deepEqual(qs.parse('operators=[">=", "<="]'), { operators: '[">=", "<="]' });
        st.end();
    });

    t.test('allows empty values', function (st) {
        st.deepEqual(qs.parse(''), {});
        st.deepEqual(qs.parse(null), {});
        st.deepEqual(qs.parse(undefined), {});
        st.end();
    });

    t.test('transforms arrays to objects', function (st) {
        st.deepEqual(qs.parse('foo[0]=bar&foo[bad]=baz'), { foo: { 0: 'bar', bad: 'baz' } });
        st.deepEqual(qs.parse('foo[bad]=baz&foo[0]=bar'), { foo: { bad: 'baz', 0: 'bar' } });
        st.deepEqual(qs.parse('foo[bad]=baz&foo[]=bar'), { foo: { bad: 'baz', 0: 'bar' } });
        st.deepEqual(qs.parse('foo[]=bar&foo[bad]=baz'), { foo: { 0: 'bar', bad: 'baz' } });
        st.deepEqual(qs.parse('foo[bad]=baz&foo[]=bar&foo[]=foo'), { foo: { bad: 'baz', 0: 'bar', 1: 'foo' } });
        st.deepEqual(qs.parse('foo[0][a]=a&foo[0][b]=b&foo[1][a]=aa&foo[1][b]=bb'), { foo: [{ a: 'a', b: 'b' }, { a: 'aa', b: 'bb' }] });

        st.deepEqual(qs.parse('a[]=b&a[t]=u&a[hasOwnProperty]=c', { allowPrototypes: false }), { a: { 0: 'b', t: 'u' } });
        st.deepEqual(qs.parse('a[]=b&a[t]=u&a[hasOwnProperty]=c', { allowPrototypes: true }), { a: { 0: 'b', t: 'u', hasOwnProperty: 'c' } });
        st.deepEqual(qs.parse('a[]=b&a[hasOwnProperty]=c&a[x]=y', { allowPrototypes: false }), { a: { 0: 'b', x: 'y' } });
        st.deepEqual(qs.parse('a[]=b&a[hasOwnProperty]=c&a[x]=y', { allowPrototypes: true }), { a: { 0: 'b', hasOwnProperty: 'c', x: 'y' } });
        st.end();
    });

    t.test('transforms arrays to objects (dot notation)', function (st) {
        st.deepEqual(qs.parse('foo[0].baz=bar&fool.bad=baz', { allowDots: true }), { foo: [{ baz: 'bar' }], fool: { bad: 'baz' } });
        st.deepEqual(qs.parse('foo[0].baz=bar&fool.bad.boo=baz', { allowDots: true }), { foo: [{ baz: 'bar' }], fool: { bad: { boo: 'baz' } } });
        st.deepEqual(qs.parse('foo[0][0].baz=bar&fool.bad=baz', { allowDots: true }), { foo: [[{ baz: 'bar' }]], fool: { bad: 'baz' } });
        st.deepEqual(qs.parse('foo[0].baz[0]=15&foo[0].bar=2', { allowDots: true }), { foo: [{ baz: ['15'], bar: '2' }] });
        st.deepEqual(qs.parse('foo[0].baz[0]=15&foo[0].baz[1]=16&foo[0].bar=2', { allowDots: true }), { foo: [{ baz: ['15', '16'], bar: '2' }] });
        st.deepEqual(qs.parse('foo.bad=baz&foo[0]=bar', { allowDots: true }), { foo: { bad: 'baz', 0: 'bar' } });
        st.deepEqual(qs.parse('foo.bad=baz&foo[]=bar', { allowDots: true }), { foo: { bad: 'baz', 0: 'bar' } });
        st.deepEqual(qs.parse('foo[]=bar&foo.bad=baz', { allowDots: true }), { foo: { 0: 'bar', bad: 'baz' } });
        st.deepEqual(qs.parse('foo.bad=baz&foo[]=bar&foo[]=foo', { allowDots: true }), { foo: { bad: 'baz', 0: 'bar', 1: 'foo' } });
        st.deepEqual(qs.parse('foo[0].a=a&foo[0].b=b&foo[1].a=aa&foo[1].b=bb', { allowDots: true }), { foo: [{ a: 'a', b: 'b' }, { a: 'aa', b: 'bb' }] });
        st.end();
    });

    t.test('correctly prunes undefined values when converting an array to an object', function (st) {
        st.deepEqual(qs.parse('a[2]=b&a[99999999]=c'), { a: { 2: 'b', 99999999: 'c' } });
        st.end();
    });

    t.test('supports malformed uri characters', function (st) {
        st.deepEqual(qs.parse('{%:%}', { strictNullHandling: true }), { '{%:%}': null });
        st.deepEqual(qs.parse('{%:%}='), { '{%:%}': '' });
        st.deepEqual(qs.parse('foo=%:%}'), { foo: '%:%}' });
        st.end();
    });

    t.test('doesn\'t produce empty keys', function (st) {
        st.deepEqual(qs.parse('_r=1&'), { _r: '1' });
        st.end();
    });

    t.test('cannot access Object prototype', function (st) {
        qs.parse('constructor[prototype][bad]=bad');
        qs.parse('bad[constructor][prototype][bad]=bad');
        st.equal(typeof Object.prototype.bad, 'undefined');
        st.end();
    });

    t.test('parses arrays of objects', function (st) {
        st.deepEqual(qs.parse('a[][b]=c'), { a: [{ b: 'c' }] });
        st.deepEqual(qs.parse('a[0][b]=c'), { a: [{ b: 'c' }] });
        st.end();
    });

    t.test('allows for empty strings in arrays', function (st) {
        st.deepEqual(qs.parse('a[]=b&a[]=&a[]=c'), { a: ['b', '', 'c'] });

        st.deepEqual(
            qs.parse('a[0]=b&a[1]&a[2]=c&a[19]=', { strictNullHandling: true, arrayLimit: 20 }),
            { a: ['b', null, 'c', ''] },
            'with arrayLimit 20 + array indices: null then empty string works'
        );
        st.deepEqual(
            qs.parse('a[]=b&a[]&a[]=c&a[]=', { strictNullHandling: true, arrayLimit: 0 }),
            { a: { 0: 'b', 1: null, 2: 'c', 3: '' } },
            'with arrayLimit 0 + array brackets: null then empty string works'
        );

        st.deepEqual(
            qs.parse('a[0]=b&a[1]=&a[2]=c&a[19]', { strictNullHandling: true, arrayLimit: 20 }),
            { a: ['b', '', 'c', null] },
            'with arrayLimit 20 + array indices: empty string then null works'
        );
        st.deepEqual(
            qs.parse('a[]=b&a[]=&a[]=c&a[]', { strictNullHandling: true, arrayLimit: 0 }),
            { a: { 0: 'b', 1: '', 2: 'c', 3: null } },
            'with arrayLimit 0 + array brackets: empty string then null works'
        );

        st.deepEqual(
            qs.parse('a[]=&a[]=b&a[]=c'),
            { a: ['', 'b', 'c'] },
            'array brackets: empty strings work'
        );
        st.end();
    });

    t.test('compacts sparse arrays', function (st) {
        st.deepEqual(qs.parse('a[10]=1&a[2]=2', { arrayLimit: 20 }), { a: ['2', '1'] });
        st.deepEqual(qs.parse('a[1][b][2][c]=1', { arrayLimit: 20 }), { a: [{ b: [{ c: '1' }] }] });
        st.deepEqual(qs.parse('a[1][2][3][c]=1', { arrayLimit: 20 }), { a: [[[{ c: '1' }]]] });
        st.deepEqual(qs.parse('a[1][2][3][c][1]=1', { arrayLimit: 20 }), { a: [[[{ c: ['1'] }]]] });
        st.end();
    });

    t.test('parses sparse arrays', function (st) {
        /* eslint no-sparse-arrays: 0 */
        st.deepEqual(qs.parse('a[4]=1&a[1]=2', { allowSparse: true }), { a: [, '2', , , '1'] });
        st.deepEqual(qs.parse('a[1][b][2][c]=1', { allowSparse: true }), { a: [, { b: [, , { c: '1' }] }] });
        st.deepEqual(qs.parse('a[1][2][3][c]=1', { allowSparse: true }), { a: [, [, , [, , , { c: '1' }]]] });
        st.deepEqual(qs.parse('a[1][2][3][c][1]=1', { allowSparse: true }), { a: [, [, , [, , , { c: [, '1'] }]]] });
        st.end();
    });

    t.test('parses semi-parsed strings', function (st) {
        st.deepEqual(qs.parse({ 'a[b]': 'c' }), { a: { b: 'c' } });
        st.deepEqual(qs.parse({ 'a[b]': 'c', 'a[d]': 'e' }), { a: { b: 'c', d: 'e' } });
        st.end();
    });

    t.test('parses buffers correctly', function (st) {
        var b = SaferBuffer.from('test');
        st.deepEqual(qs.parse({ a: b }), { a: b });
        st.end();
    });

    t.test('parses jquery-param strings', function (st) {
        // readable = 'filter[0][]=int1&filter[0][]==&filter[0][]=77&filter[]=and&filter[2][]=int2&filter[2][]==&filter[2][]=8'
        var encoded = 'filter%5B0%5D%5B%5D=int1&filter%5B0%5D%5B%5D=%3D&filter%5B0%5D%5B%5D=77&filter%5B%5D=and&filter%5B2%5D%5B%5D=int2&filter%5B2%5D%5B%5D=%3D&filter%5B2%5D%5B%5D=8';
        var expected = { filter: [['int1', '=', '77'], 'and', ['int2', '=', '8']] };
        st.deepEqual(qs.parse(encoded), expected);
        st.end();
    });

    t.test('continues parsing when no parent is found', function (st) {
        st.deepEqual(qs.parse('[]=&a=b'), { 0: '', a: 'b' });
        st.deepEqual(qs.parse('[]&a=b', { strictNullHandling: true }), { 0: null, a: 'b' });
        st.deepEqual(qs.parse('[foo]=bar'), { foo: 'bar' });
        st.end();
    });

    t.test('does not error when parsing a very long array', function (st) {
        var str = 'a[]=a';
        while (Buffer.byteLength(str) < 128 * 1024) {
            str = str + '&' + str;
        }

        st.doesNotThrow(function () {
            qs.parse(str);
        });

        st.end();
    });

    t.test('parses many indexed keys under a large arrayLimit', function (st) {
        var count = 5000;
        var parts = [];
        var expected = [];
        for (var i = 0; i < count; i++) {
            parts[parts.length] = 'a[' + (count - 1 - i) + ']=' + (count - 1 - i);
            expected[i] = String(i);
        }

        st.deepEqual(
            qs.parse(parts.join('&'), { arrayLimit: count, parameterLimit: count }),
            { a: expected },
            'indices given in reverse order build an ordered array'
        );

        st.deepEqual(
            qs.parse('a[3]=d&a[1]=b&a[3]=e&a[0]=a', { arrayLimit: 10 }),
            { a: ['a', 'b', ['d', 'e']] },
            'a repeated index combines, and sparse entries compact in index order'
        );

        st.deepEqual(
            qs.parse('a[2][b]=c&a[2][d]=e&a[0]=x', { arrayLimit: 10 }),
            { a: ['x', { b: 'c', d: 'e' }] },
            'objects at the same index merge'
        );

        st.end();
    });

    t.test('does not throw when a native prototype has an enumerable property', function (st) {
        st.intercept(Object.prototype, 'crash', { value: '' });
        st.intercept(Array.prototype, 'crash', { value: '' });

        st.doesNotThrow(qs.parse.bind(null, 'a=b'));
        st.deepEqual(qs.parse('a=b'), { a: 'b' });
        st.doesNotThrow(qs.parse.bind(null, 'a[][b]=c'));
        st.deepEqual(qs.parse('a[][b]=c'), { a: [{ b: 'c' }] });

        st.end();
    });

    t.test('parses a string with an alternative string delimiter', function (st) {
        st.deepEqual(qs.parse('a=b;c=d', { delimiter: ';' }), { a: 'b', c: 'd' });
        st.end();
    });

    t.test('parses a string with an alternative RegExp delimiter', function (st) {
        st.deepEqual(qs.parse('a=b; c=d', { delimiter: /[;,] */ }), { a: 'b', c: 'd' });
        st.end();
    });

    t.test('does not use non-splittable objects as delimiters', function (st) {
        st.deepEqual(qs.parse('a=b&c=d', { delimiter: true }), { a: 'b', c: 'd' });
        st.end();
    });

    t.test('allows overriding parameter limit', function (st) {
        st.deepEqual(qs.parse('a=b&c=d', { parameterLimit: 1 }), { a: 'b' });
        st.end();
    });

    t.test('allows setting the parameter limit to Infinity', function (st) {
        st.deepEqual(qs.parse('a=b&c=d', { parameterLimit: Infinity }), { a: 'b', c: 'd' });
        st.end();
    });

    t.test('allows overriding array limit', function (st) {
        st.deepEqual(qs.parse('a[0]=b', { arrayLimit: -1 }), { a: { 0: 'b' } });
        st.deepEqual(qs.parse('a[0]=b', { arrayLimit: 0 }), { a: { 0: 'b' } });

        st.deepEqual(qs.parse('a[-1]=b', { arrayLimit: -1 }), { a: { '-1': 'b' } });
        st.deepEqual(qs.parse('a[-1]=b', { arrayLimit: 0 }), { a: { '-1': 'b' } });

        st.deepEqual(qs.parse('a[0]=b&a[1]=c', { arrayLimit: -1 }), { a: { 0: 'b', 1: 'c' } });
        st.deepEqual(qs.parse('a[0]=b&a[1]=c', { arrayLimit: 0 }), { a: { 0: 'b', 1: 'c' } });

        st.end();
    });

    t.test('allows disabling array parsing', function (st) {
        var indices = qs.parse('a[0]=b&a[1]=c', { parseArrays: false });
        st.deepEqual(indices, { a: { 0: 'b', 1: 'c' } });
        st.equal(Array.isArray(indices.a), false, 'parseArrays:false, indices case is not an array');

        var emptyBrackets = qs.parse('a[]=b', { parseArrays: false });
        st.deepEqual(emptyBrackets, { a: { 0: 'b' } });
        st.equal(Array.isArray(emptyBrackets.a), false, 'parseArrays:false, empty brackets case is not an array');

        st.end();
    });

    t.test('allows for query string prefix', function (st) {
        st.deepEqual(qs.parse('?foo=bar', { ignoreQueryPrefix: true }), { foo: 'bar' });
        st.deepEqual(qs.parse('foo=bar', { ignoreQueryPrefix: true }), { foo: 'bar' });
        st.deepEqual(qs.parse('?foo=bar', { ignoreQueryPrefix: false }), { '?foo': 'bar' });

        st.end();
    });

    t.test('parses an object', function (st) {
        var input = {
            'user[name]': { 'pop[bob]': 3 },
            'user[email]': null
        };

        var expected = {
            user: {
                name: { 'pop[bob]': 3 },
                email: null
            }
        };

        var result = qs.parse(input);

        st.deepEqual(result, expected);
        st.end();
    });

    t.test('parses an object whose arrays have non-index properties or `undefined` elements', function (st) {
        var withProperty = ['x'];
        withProperty.foo = 'F';
        st.deepEqual(qs.parse({ a: withProperty }), { a: ['x'] }, 'a non-index property is dropped when compacting');

        st.deepEqual(
            qs.parse({ a: [void undefined, 'x'], 'a[b]': 'y' }),
            { a: { 1: 'x', b: 'y' } },
            'an `undefined` element is dropped when converting to an object'
        );

        st.end();
    });

    t.test('parses an object whose array is reached from more than one place', function (st) {
        var shared = ['x'];
        shared[3] = 'y';
        var result = qs.parse({ a: shared, b: shared });
        st.deepEqual(result.a, ['x', 'y'], 'the key the copy was reached from first is compacted');
        st.deepEqual(result.b, ['x', 'y'], 'so is the other key');
        st.equal(result.a, result.b, 'both keys still hold one copy');

        var twice = ['x'];
        twice[3] = 'y';
        st.deepEqual(qs.parse({ a: [twice, twice] }).a, [['x', 'y'], ['x', 'y']], 'twice inside one array');

        var cyclic = ['x'];
        cyclic[3] = cyclic;
        var self = qs.parse({ a: cyclic }).a;
        st.deepEqual(Object.keys(self), ['0', '1'], 'a cyclic array is compacted');
        st.equal(self[1], self, 'and keeps its cycle');

        st.end();
    });

    t.test('does not put an array the caller supplied into the output when it is used more than once', function (st) {
        var emptyValue = ['e'];
        var fromEmptyValue = qs.parse('a&b', { strictEmptyHandling: true, emptyValue: emptyValue });
        st.deepEqual(fromEmptyValue, { a: ['e'], b: ['e'] }, 'each key gets the elements of `emptyValue`');
        st.notEqual(fromEmptyValue.a, emptyValue, 'the first key does not hold the `emptyValue` array');
        st.notEqual(fromEmptyValue.b, emptyValue, 'neither does the second');
        st.equal(fromEmptyValue.a, fromEmptyValue.b, 'both keys hold one copy');

        var decoded = [];
        decoded[1] = 'd';
        var fromDecoder = qs.parse('a=1&b=2', {
            decoder: function (str, defaultDecoder, charset, type) {
                return type === 'value' ? decoded : defaultDecoder(str, defaultDecoder, charset);
            }
        });
        st.deepEqual(fromDecoder, { a: ['d'], b: ['d'] }, 'each key gets the compacted elements of the array from the decoder');
        st.notEqual(fromDecoder.a, decoded, 'the first key does not hold the array from the decoder');
        st.notEqual(fromDecoder.b, decoded, 'neither does the second');
        st.equal(fromDecoder.a, fromDecoder.b, 'both keys hold one copy');
        st.deepEqual(Object.keys(decoded), ['1'], 'the array from the decoder is not compacted');

        st.end();
    });

    t.test('parses string with comma as array divider', function (st) {
        st.deepEqual(qs.parse('foo=bar,tee', { comma: true }), { foo: ['bar', 'tee'] });
        st.deepEqual(qs.parse('foo[bar]=coffee,tee', { comma: true }), { foo: { bar: ['coffee', 'tee'] } });
        st.deepEqual(qs.parse('foo=', { comma: true }), { foo: '' });
        st.deepEqual(qs.parse('foo', { comma: true }), { foo: '' });
        st.deepEqual(qs.parse('foo', { comma: true, strictNullHandling: true }), { foo: null });

        // test cases inversed from from stringify tests
        st.deepEqual(qs.parse('a[0]=c'), { a: ['c'] });
        st.deepEqual(qs.parse('a[]=c'), { a: ['c'] });
        st.deepEqual(qs.parse('a[]=c', { comma: true }), { a: ['c'] });

        st.deepEqual(qs.parse('a[0]=c&a[1]=d'), { a: ['c', 'd'] });
        st.deepEqual(qs.parse('a[]=c&a[]=d'), { a: ['c', 'd'] });
        st.deepEqual(qs.parse('a=c,d', { comma: true }), { a: ['c', 'd'] });

        st.end();
    });

    t.test('parses values with comma as array divider', function (st) {
        st.deepEqual(qs.parse({ foo: 'bar,tee' }, { comma: false }), { foo: 'bar,tee' });
        st.deepEqual(qs.parse({ foo: 'bar,tee' }, { comma: true }), { foo: ['bar', 'tee'] });
        st.end();
    });

    t.test('object-input comma values and arrayLimit', function (st) {
        st.deepEqual(qs.parse('a=y,z', { comma: true, arrayLimit: 0 }), { a: { 0: 'y', 1: 'z' } }, 'string input converts');
        st.deepEqual(qs.parse({ a: 'y,z,w' }, { comma: true, arrayLimit: 3 }), { a: ['y', 'z', 'w'] }, 'exactly at the limit stays an array');
        st.deepEqual(qs.parse({ a: ['y', 'z', 'w'] }, { comma: true, arrayLimit: 2 }), { a: ['y', 'z', 'w'] }, 'a caller-built array is not converted');
        st.deepEqual(qs.parse({ 'a[]': 'y,z,w' }, { comma: true, arrayLimit: 2 }), { a: { 0: 'y', 1: 'z', 2: 'w' } }, 'under [] it converts');
        st['throws'](
            function () { qs.parse({ a: 'y,z' }, { comma: true, arrayLimit: 0, throwOnLimitExceeded: true }); },
            new RangeError('Array limit exceeded. Only 0 elements allowed in an array.'),
            'throws with throwOnLimitExceeded'
        );
        st.end();
    });

    t.test('object-input comma values convert past arrayLimit like string input', function (st) {
        st.deepEqual(qs.parse({ a: 'y,z' }, { comma: true, arrayLimit: 0 }), { a: { 0: 'y', 1: 'z' } });
        st.deepEqual(qs.parse({ a: 'y,z,w' }, { comma: true, arrayLimit: 2 }), { a: { 0: 'y', 1: 'z', 2: 'w' } });
        st.deepEqual(qs.parse({ 'a[b]': 'y,z,w' }, { comma: true, arrayLimit: 2 }), { a: { b: { 0: 'y', 1: 'z', 2: 'w' } } }, 'nested key');
        st.deepEqual(qs.parse({ 'a[0]': 'y,z,w' }, { comma: true, arrayLimit: 2 }), { a: [{ 0: 'y', 1: 'z', 2: 'w' }] }, 'under an index');
        st.deepEqual(
            qs.parse({ a: 'y,z' }, { comma: true, arrayLimit: 0, plainObjects: true }),
            { __proto__: null, a: { __proto__: null, 0: 'y', 1: 'z' } },
            'plainObjects gives a null-prototype object'
        );
        st.end();
    });

    t.test('use number decoder, parses string that has one number with comma option enabled', function (st) {
        var decoder = function (str, defaultDecoder, charset, type) {
            if (!isNaN(Number(str))) {
                return parseFloat(str);
            }
            return defaultDecoder(str, defaultDecoder, charset, type);
        };

        st.deepEqual(qs.parse('foo=1', { comma: true, decoder: decoder }), { foo: 1 });
        st.deepEqual(qs.parse('foo=0', { comma: true, decoder: decoder }), { foo: 0 });

        st.end();
    });

    t.test('parses brackets holds array of arrays when having two parts of strings with comma as array divider', function (st) {
        st.deepEqual(qs.parse('foo[]=1,2,3&foo[]=4,5,6', { comma: true }), { foo: [['1', '2', '3'], ['4', '5', '6']] });
        st.deepEqual(qs.parse('foo[]=1,2,3&foo[]=', { comma: true }), { foo: [['1', '2', '3'], ''] });
        st.deepEqual(qs.parse('foo[]=1,2,3&foo[]=,', { comma: true }), { foo: [['1', '2', '3'], ['', '']] });
        st.deepEqual(qs.parse('foo[]=1,2,3&foo[]=a', { comma: true }), { foo: [['1', '2', '3'], 'a'] });

        st.end();
    });

    t.test('parses url-encoded brackets holds array of arrays when having two parts of strings with comma as array divider', function (st) {
        st.deepEqual(qs.parse('foo%5B%5D=1,2,3&foo%5B%5D=4,5,6', { comma: true }), { foo: [['1', '2', '3'], ['4', '5', '6']] });
        st.deepEqual(qs.parse('foo%5B%5D=1,2,3&foo%5B%5D=', { comma: true }), { foo: [['1', '2', '3'], ''] });
        st.deepEqual(qs.parse('foo%5B%5D=1,2,3&foo%5B%5D=,', { comma: true }), { foo: [['1', '2', '3'], ['', '']] });
        st.deepEqual(qs.parse('foo%5B%5D=1,2,3&foo%5B%5D=a', { comma: true }), { foo: [['1', '2', '3'], 'a'] });

        st.end();
    });

    t.test('parses comma delimited array while having percent-encoded comma treated as normal text', function (st) {
        st.deepEqual(qs.parse('foo=a%2Cb', { comma: true }), { foo: 'a,b' });
        st.deepEqual(qs.parse('foo=a%2C%20b,d', { comma: true }), { foo: ['a, b', 'd'] });
        st.deepEqual(qs.parse('foo=a%2C%20b,c%2C%20d', { comma: true }), { foo: ['a, b', 'c, d'] });

        st.end();
    });

    t.test('parses an object in dot notation', function (st) {
        var input = {
            'user.name': { 'pop[bob]': 3 },
            'user.email.': null
        };

        var expected = {
            user: {
                name: { 'pop[bob]': 3 },
                email: null
            }
        };

        var result = qs.parse(input, { allowDots: true });

        st.deepEqual(result, expected);
        st.end();
    });

    t.test('parses an object and not child values', function (st) {
        var input = {
            'user[name]': { 'pop[bob]': { test: 3 } },
            'user[email]': null
        };

        var expected = {
            user: {
                name: { 'pop[bob]': { test: 3 } },
                email: null
            }
        };

        var result = qs.parse(input);

        st.deepEqual(result, expected);
        st.end();
    });

    t.test('does not mutate an object input', function (st) {
        var arr = ['x'];
        st.deepEqual(qs.parse({ a: arr, 'a[]': 'y' }), { a: ['x', 'y'] }, 'appends to a copy of an input array');
        st.deepEqual(arr, ['x'], 'the input array is unchanged');

        var nested = { b: ['x'] };
        st.deepEqual(qs.parse({ a: nested, 'a[b][]': 'y' }), { a: { b: ['x', 'y'] } }, 'appends to a copy of a nested input array');
        st.deepEqual(nested, { b: ['x'] }, 'the nested input array is unchanged');

        var obj = { b: 'c' };
        st.deepEqual(qs.parse({ a: obj, 'a[d]': 'e' }), { a: { b: 'c', d: 'e' } }, 'merges into a copy of an input object');
        st.deepEqual(obj, { b: 'c' }, 'the input object is unchanged');

        var sparse = { b: [1, undefined, 2] };
        st.deepEqual(qs.parse({ a: sparse }), { a: { b: [1, 2] } }, 'compacts a copy of an input array');
        st.deepEqual(sparse, { b: [1, undefined, 2] }, 'the input array is not compacted');

        var nullProto = { __proto__: null, b: 'c' };
        st.equal(Object.getPrototypeOf(qs.parse({ a: nullProto }).a), null, 'a null-prototype input object stays null-prototype');

        var date = new Date(0);
        st.equal(qs.parse({ a: date }).a, date, 'a non-plain object is not copied');

        var cyclic = { b: 'c' };
        cyclic.self = cyclic;
        var result = qs.parse({ a: cyclic });
        st.notEqual(result.a, cyclic, 'a cyclic input object is copied');
        st.equal(result.a.self, result.a, 'the copy keeps the cycle');

        st.end();
    });

    t.test('object input: a value merged into a cyclic value', function (st) {
        var outer = {};
        outer.x = outer;
        var result = qs.parse({ 'a[0]': 'x', a: [outer, { x: { y: 'z' } }] });
        st.equal(result.a[0], 'x');
        st.equal(result.a[1].x, result.a[1], 'the merged copy keeps the cycle');
        st.equal(result.a[1].y, 'z', 'the other value\'s keys are merged in');

        st.end();
    });

    t.test('object input: cyclic values that meet in a merge', function (st) {
        var c1 = { b: 'c' };
        c1.self = c1;
        var c2 = { b: 'c' };
        c2.self = c2;
        var result = qs.parse({ 'a[0]': 'x', a: [c1, c2] });
        st.equal(result.a[0], 'x');
        st.deepEqual(result.a[1].b, ['c', 'c'], 'the two values are merged');
        st.equal(result.a[1].self, result.a[1], 'the merged copy keeps the cycle');

        var same = { b: 'c' };
        same.self = same;
        var twice = qs.parse({ 'a[0]': 'x', a: [same, same] });
        st.deepEqual(twice.a[1].b, ['c', 'c'], 'a cyclic value merged into itself');
        st.equal(twice.a[1].self, twice.a[1], 'keeps its cycle');

        st.end();
    });

    t.test('object input: a value that shares a key with a bracket key is wrapped with it', function (st) {
        st.deepEqual(qs.parse({ 'b[c]': 'x', b: 3 }), { b: [{ c: 'x' }, 3] }, 'a primitive after a bracket key');
        st.deepEqual(qs.parse({ b: 3, 'b[c]': 'x' }), { b: [3, { c: 'x' }] }, 'a primitive before a bracket key');

        var date = new Date(0);
        st.equal(qs.parse({ a: date }).a, date, 'a lone Date is kept by identity');

        st.end();
    });

    t.test('object input: a Date or RegExp that shares a key with a bracket key is a value, and is not mutated', function (st) {
        var date = new Date(0);
        var dateFirst = qs.parse({ b: date, 'b[c]': 'x' });
        st.deepEqual(dateFirst, { b: [new Date(0), { c: 'x' }] }, 'a Date then a bracket key wraps both');
        st.equal(dateFirst.b[0], date, 'the Date is kept by identity');
        st.deepEqual(Object.keys(date), [], 'the input Date gains no property');

        var dateLast = qs.parse({ 'b[0]': 'x', b: date });
        st.deepEqual(dateLast, { b: ['x', new Date(0)] }, 'a Date after an index is appended');
        st.equal(dateLast.b[1], date, 'the appended Date is kept by identity');

        var re = /re/;
        var reLast = qs.parse({ 'b[c]': 'x', b: re });
        st.deepEqual(reLast, { b: [{ c: 'x' }, /re/] }, 'a RegExp after a bracket key wraps both');
        st.equal(reLast.b[1], re, 'the RegExp is kept by identity');

        var reFirst = qs.parse({ b: re, 'b[c]': 'x' });
        st.deepEqual(reFirst, { b: [/re/, { c: 'x' }] }, 'a RegExp then a bracket key wraps both');
        st.deepEqual(Object.keys(re), [], 'the input RegExp gains no property');

        var dateAppend = qs.parse({ b: date, 'b[]': 'y' });
        st.deepEqual(dateAppend, { b: [new Date(0), 'y'] }, 'a Date then an append gives two elements');
        st.equal(dateAppend.b[0], date, 'the Date before an append is kept by identity');

        st.deepEqual(
            qs.parse({ b: date, '[b]': 'x' }, { strictMerge: false }),
            { b: [new Date(0), 'x'] },
            'without strictMerge, a primitive does not become a key on the Date'
        );
        st.deepEqual(Object.keys(date), [], 'the input Date still gains no property');
        st.deepEqual(
            qs.parse({ 'b[c]': 'x', b: date }, { strictMerge: false }),
            { b: [{ c: 'x' }, new Date(0)] },
            'without strictMerge, a Date after a bracket key wraps both'
        );

        st.end();
    });

    t.test('object input: leaves the arrays inside a non-plain object alone', function (st) {
        var Holder = function Holder(list) {
            this.list = list;
        };
        var sparse = function () {
            var arr = ['x'];
            arr[3] = 'y';
            return arr;
        };

        var list = sparse();
        var holder = new Holder(list);
        st.equal(qs.parse({ a: holder }).a, holder, 'the non-plain object is kept by identity');
        st.equal(holder.list, list, 'its array is not replaced');
        st.deepEqual(Object.keys(list), ['0', '3'], 'and is not compacted');

        var frozen = Object.freeze(new Holder(sparse()));
        st.equal(qs.parse({ a: frozen }).a, frozen, 'a frozen non-plain object holding a sparse array is kept as is');

        var frozenList = Object.freeze(sparse());
        st.equal(qs.parse({ a: new Holder(frozenList) }).a.list, frozenList, 'so is a frozen sparse array inside a non-plain object');

        st.end();
    });

    t.test('does not blow up when Buffer global is missing', function (st) {
        var restore = mockProperty(global, 'Buffer', { 'delete': true });

        var result = qs.parse('a=b&c=d');

        restore();

        st.deepEqual(result, { a: 'b', c: 'd' });
        st.end();
    });

    t.test('does not crash when parsing circular references', function (st) {
        var a = {};
        a.b = a;

        var parsed;

        st.doesNotThrow(function () {
            parsed = qs.parse({ 'foo[bar]': 'baz', 'foo[baz]': a });
        });

        st.equal('foo' in parsed, true, 'parsed has "foo" property');
        st.equal('bar' in parsed.foo, true);
        st.equal('baz' in parsed.foo, true);
        st.equal(parsed.foo.bar, 'baz');
        st.deepEqual(parsed.foo.baz, a);
        st.end();
    });

    t.test('does not crash on multi-step circular references', function (st) {
        var a = {};
        a.b = { c: { d: a } };

        var parsed;

        st.doesNotThrow(function () {
            parsed = qs.parse({ foo: a });
        });

        st.equal('foo' in parsed, true, 'parsed has "foo" property');
        st.equal(parsed.foo.b.c.d, parsed.foo, 'the multi-step cycle is preserved');
        st.end();
    });

    t.test('does not crash when parsing deep objects', function (st) {
        var parsed;
        var str = 'foo';

        for (var i = 0; i < 5000; i++) {
            str += '[p]';
        }

        str += '=bar';

        st.doesNotThrow(function () {
            parsed = qs.parse(str, { depth: 5000 });
        });

        st.equal('foo' in parsed, true, 'parsed has "foo" property');

        var depth = 0;
        var ref = parsed.foo;
        while ((ref = ref.p)) {
            depth += 1;
        }

        st.equal(depth, 5000, 'parsed is 5000 properties deep');

        st.end();
    });

    t.test('parses null objects correctly', { skip: !hasProto }, function (st) {
        var a = { __proto__: null, b: 'c' };

        st.deepEqual(qs.parse(a), { b: 'c' });
        var result = qs.parse({ a: a });
        st.equal('a' in result, true, 'result has "a" property');
        st.deepEqual(result.a, a);
        st.end();
    });

    t.test('parses dates correctly', function (st) {
        var now = new Date();
        st.deepEqual(qs.parse({ a: now }), { a: now });
        st.end();
    });

    t.test('parses regular expressions correctly', function (st) {
        var re = /^test$/;
        st.deepEqual(qs.parse({ a: re }), { a: re });
        st.end();
    });

    t.test('does not allow overwriting prototype properties', function (st) {
        st.deepEqual(qs.parse('a[hasOwnProperty]=b', { allowPrototypes: false }), {});
        st.deepEqual(qs.parse('hasOwnProperty=b', { allowPrototypes: false }), {});

        st.deepEqual(
            qs.parse('toString', { allowPrototypes: false }),
            {},
            'bare "toString" results in {}'
        );

        st.end();
    });

    t.test('can allow overwriting prototype properties', function (st) {
        st.deepEqual(qs.parse('a[hasOwnProperty]=b', { allowPrototypes: true }), { a: { hasOwnProperty: 'b' } });
        st.deepEqual(qs.parse('hasOwnProperty=b', { allowPrototypes: true }), { hasOwnProperty: 'b' });

        st.deepEqual(
            qs.parse('toString', { allowPrototypes: true }),
            { toString: '' },
            'bare "toString" results in { toString: "" }'
        );

        st.end();
    });

    t.test('does not crash when the global Object prototype is frozen', { skip: !hasPropertyDescriptors || !hasOverrideMistake }, function (st) {
        // We can't actually freeze the global Object prototype as that will interfere with other tests, and once an object is frozen, it
        // can't be unfrozen. Instead, we add a new non-writable property to simulate this.
        st.teardown(mockProperty(Object.prototype, 'frozenProp', { value: 'foo', nonWritable: true, nonEnumerable: true }));

        st['throws'](
            function () {
                var obj = {};
                obj.frozenProp = 'bar';
            },
            // node < 6 has a different error message
            /^TypeError: Cannot assign to read only property 'frozenProp' of (?:object '#<Object>'|#<Object>)/,
            'regular assignment of an inherited non-writable property throws'
        );

        var parsed;
        st.doesNotThrow(
            function () {
                parsed = qs.parse('frozenProp', { allowPrototypes: false });
            },
            'parsing a nonwritable Object.prototype property does not throw'
        );

        st.deepEqual(parsed, {}, 'bare "frozenProp" results in {}');

        st.end();
    });

    t.test('params starting with a closing bracket', function (st) {
        st.deepEqual(qs.parse(']=toString'), { ']': 'toString' });
        st.deepEqual(qs.parse(']]=toString'), { ']]': 'toString' });
        st.deepEqual(qs.parse(']hello]=toString'), { ']hello]': 'toString' });
        st.end();
    });

    t.test('params starting with a starting bracket', function (st) {
        st.deepEqual(qs.parse('[=toString'), { '[': 'toString' });
        st.deepEqual(qs.parse('[[=toString'), { '[[': 'toString' });
        st.deepEqual(qs.parse('[hello[=toString'), { '[hello[': 'toString' });
        st.end();
    });

    t.test('add keys to objects', function (st) {
        st.deepEqual(
            qs.parse('a[b]=c&a=d', { strictMerge: false }),
            { a: { b: 'c', d: true } },
            'can add keys to objects'
        );

        st.deepEqual(
            qs.parse('a[b]=c&a=toString', { strictMerge: false }),
            { a: { b: 'c' } },
            'can not overwrite prototype'
        );

        st.deepEqual(
            qs.parse('a[b]=c&a=toString', { strictMerge: false, allowPrototypes: true }),
            { a: { b: 'c', toString: true } },
            'can overwrite prototype with allowPrototypes true'
        );

        st.deepEqual(
            qs.parse('a[b]=c&a=toString', { strictMerge: false, plainObjects: true }),
            { __proto__: null, a: { __proto__: null, b: 'c', toString: true } },
            'can overwrite prototype with plainObjects true'
        );

        st.deepEqual(
            qs.parse('a[b]=c&a=', { strictMerge: false }),
            { a: { b: 'c' } },
            'an empty value does not add an empty key'
        );
        st.deepEqual(
            qs.parse('a[b]=c&a', { strictMerge: false, strictNullHandling: true }),
            { a: { b: 'c' } },
            'a null value does not add a `null` key'
        );
        st.deepEqual(
            qs.parse('a[b]=c&a=', { strictMerge: false, plainObjects: true }),
            { __proto__: null, a: { __proto__: null, b: 'c' } },
            'an empty value does not add an empty key with plainObjects true'
        );

        st.end();
    });

    t.test('strictMerge wraps object and primitive into an array', function (st) {
        st.deepEqual(
            qs.parse('a[b]=c&a=d'),
            { a: [{ b: 'c' }, 'd'] },
            'object then primitive produces array'
        );

        st.deepEqual(
            qs.parse('a=d&a[b]=c'),
            { a: ['d', { b: 'c' }] },
            'primitive then object produces array'
        );

        st.deepEqual(
            qs.parse('a[b]=c&a=toString'),
            { a: [{ b: 'c' }, 'toString'] },
            'prototype-colliding value is preserved in array'
        );

        st.deepEqual(
            qs.parse('a[b]=c&a=toString', { plainObjects: true }),
            { __proto__: null, a: [{ __proto__: null, b: 'c' }, 'toString'] },
            'plainObjects preserved in array wrapping'
        );

        st.end();
    });

    t.test('strictMerge conflicts do not overwrite indexed values already at that path', function (st) {
        st.deepEqual(
            qs.parse('a[z]=o&a=p&a[y]=q&a[2]=keep&[a]=r'),
            { a: { 0: { z: 'o' }, 1: 'p', 2: 'keep', 3: 'r', y: 'q' } },
            'an indexed key merged into the container is kept'
        );

        st.deepEqual(
            qs.parse('a[z]=o&a=p&a[2]=keep&a[y]=q&[a]=r'),
            { a: { 0: { z: 'o' }, 1: 'p', 2: 'keep', 3: 'r', y: 'q' } },
            'an indexed key that extended the container while it was an array is kept'
        );

        st.end();
    });

    t.test('strictMerge conflicts append in either order', function (st) {
        st.deepEqual(
            qs.parse('a[b]=1&a=x&a[c]=2&[a]=y'),
            { a: { 0: { b: '1' }, 1: 'x', 2: 'y', c: '2' } },
            'object first: a later conflict appends to the container'
        );
        st.deepEqual(
            qs.parse('a=x&a[]=y&a[c]=2&[a]=z'),
            { a: [{ 0: 'x', 1: 'y', c: '2' }, 'z'] },
            'a primitive combined with an array is not a conflict container'
        );
        st.deepEqual(
            qs.parse('a=x&a[b]=1&a[c]=2&[a]=y', { strictMerge: false }),
            { a: { 0: 'x', 1: { b: '1' }, c: '2', y: true } },
            'without strictMerge, a primitive merged into an object becomes a key'
        );

        st.deepEqual(
            qs.parse('a=x&a[b]=1&a[c]=2&[a]=y'),
            { a: { 0: 'x', 1: { b: '1' }, 2: 'y', c: '2' } },
            'primitive first: a later conflict appends to the container instead of wrapping it'
        );
        st.deepEqual(
            qs.parse('a=x&a[b]=1&a[2]=keep&a[c]=2&[a]=y'),
            { a: { 0: 'x', 1: { b: '1' }, 2: 'keep', 3: 'y', c: '2' } },
            'primitive first: an indexed value already in the container is kept'
        );
        st['throws'](
            function () { qs.parse('a=x&a[b]=1&a[c]=2&[a]=y', { arrayLimit: 2, throwOnLimitExceeded: true }); },
            new RangeError('Array limit exceeded. Only 2 elements allowed in an array.'),
            'primitive first: a third conflicting value throws past arrayLimit, as with the object first'
        );

        st.end();
    });

    t.test('strictMerge conflicts do not overwrite values once the container overflows', function (st) {
        st.deepEqual(
            qs.parse('a[z]=v0&a=v1&a[y]=v2&[a]=v3&[a]x=v4&a[2]=v5&[a]x1=v6', { arrayLimit: 2 }),
            { a: { 0: { z: 'v0' }, 1: 'v1', 2: ['v3', 'v5'], 3: 'v4', 4: 'v6', y: 'v2' } },
            'a conflict appended after the container overflowed keeps every value'
        );

        st.deepEqual(
            qs.parse('a[2]=v1&a=v5&a=v7&[a]x=v9', { parseArrays: false, arrayLimit: 1 }),
            { a: { 0: 'v5', 1: 'v7', 2: 'v1', 3: 'v9' } },
            'an index the container already holds is not reused'
        );

        st.end();
    });

    t.test('values past the limit keep the indices and objects they would have in an array', function (st) {
        st.deepEqual(qs.parse('a[1]=x&a[0]=y', { arrayLimit: 0 }), { a: { 0: 'y', 1: 'x' } }, 'an explicit index 0 fills its free slot');
        st.deepEqual(qs.parse('a[][x]=1&a[][y]=2', { arrayLimit: 0 }), { a: { 0: { x: '1', y: '2' } } }, 'objects under [] merge into one element');
        st.deepEqual(qs.parse('a[2]=x&a=y&a=z', { arrayLimit: 1 }), { a: { 0: 'y', 1: 'z', 2: 'x' } }, 'plain values fill the free indices');
        st.deepEqual(qs.parse('a[2]=x&a[]=y&a[]=z', { arrayLimit: 1 }), { a: { 0: 'y', 1: 'z', 2: 'x' } }, '[] values fill the free indices');
        st.deepEqual(qs.parse('a[5]=x&a[]=y&a[]=z', { arrayLimit: 1 }), { a: { 0: 'y', 1: 'z', 5: 'x' } }, 'a sparse index is kept');

        st.deepEqual(
            qs.parse('a[x]=v0&a=v1&a=v2&a[]=v3', { arrayLimit: 1 }),
            { a: { 0: { 0: 'v1', 1: 'v3' }, 1: 'v2', x: 'v0' } },
            'a container with a named key is an object, so a [] value merges into index 0'
        );
        st.deepEqual(
            qs.parse('a=v0&a[1]=v1&a[x]=v2&a[]=v3', { arrayLimit: 1 }),
            { a: { 0: { 0: 'v0', 1: 'v3' }, 1: 'v1', x: 'v2' } },
            'a named key added after the container overflowed makes it an object too'
        );
        st.deepEqual(
            qs.parse('a[x]=v0&a[0]=v1&a[]=v2', { arrayLimit: 0 }),
            { a: { 0: { 0: 'v1', 1: 'v2' }, x: 'v0' } },
            'an object that held a named key before it overflowed'
        );
        st.deepEqual(
            qs.parse('a[x]=v0&a[25]=v1&a[30]=v2&a=v3'),
            { a: { 25: 'v1', 30: 'v2', 31: 'v3', x: 'v0' } },
            'a plain value goes after the highest index an object past the limit holds'
        );
        st.deepEqual(
            qs.parse('a[x]=v0&a[25]=v1&a[40x]=v2&a=v3'),
            { a: { 25: 'v1', 26: 'v3', x: 'v0', '40x': 'v2' } },
            'a key that only starts with digits does not move the next index'
        );

        st.end();
    });

    t.test('strictMerge combines strings and dotted objects with the same key', function (st) {
        st.deepEqual(
            qs.parse('a=val1&a.b=val2', { allowDots: true }),
            { a: ['val1', { b: 'val2' }] },
            'string + object'
        );
        st.deepEqual(
            qs.parse('a.b=val2&a=val1', { allowDots: true }),
            { a: [{ b: 'val2' }, 'val1'] },
            'object + string'
        );

        st.deepEqual(
            qs.parse('a.b=val2&a=val1&a.c=val3', { allowDots: true }),
            { a: { 0: { b: 'val2' }, 1: 'val1', c: 'val3' } },
            'object + string + object'
        );

        st.deepEqual(
            qs.parse('a.b=val2&a=val1&a=val3', { allowDots: true }),
            { a: { 0: 'val1', 1: 'val3', b: 'val2' } },
            'object + string + string'
        );
        st.deepEqual(
            qs.parse('a=val1&a.b=val2&a=val3', { allowDots: true }),
            { a: { 0: 'val1', 1: 'val3', b: 'val2' } },
            'string + object + string'
        );

        st.deepEqual(
            qs.parse('a=val1&a=val2&a=val3&a.b=val4', { allowDots: true }),
            { a: { 0: 'val1', 1: 'val2', 2: 'val3', b: 'val4' } },
            'string + string + string + object'
        );

        st.deepEqual(
            qs.parse('a=val1&a.b=val2&a.b=val3', { allowDots: true }),
            { a: ['val1', { b: ['val2', 'val3'] }] },
            'string + object + object'
        );

        st.deepEqual(
            qs.parse('a.b.c=val3&a.b=val2&a=val1', { allowDots: true }),
            { a: [{ b: [{ c: 'val3' }, 'val2'] }, 'val1'] },
            'nested object + object + string'
        );

        st.end();
    });

    t.test('dunder proto is ignored', function (st) {
        var payload = 'categories[__proto__]=login&categories[__proto__]&categories[length]=42';
        var result = qs.parse(payload, { allowPrototypes: true });

        st.deepEqual(
            result,
            {
                categories: {
                    length: '42'
                }
            },
            'silent [[Prototype]] payload'
        );

        var plainResult = qs.parse(payload, { allowPrototypes: true, plainObjects: true });

        st.deepEqual(
            plainResult,
            {
                __proto__: null,
                categories: {
                    __proto__: null,
                    length: '42'
                }
            },
            'silent [[Prototype]] payload: plain objects'
        );

        var query = qs.parse('categories[__proto__]=cats&categories[__proto__]=dogs&categories[some][json]=toInject', { allowPrototypes: true });

        st.notOk(Array.isArray(query.categories), 'is not an array');
        st.notOk(query.categories instanceof Array, 'is not instanceof an array');
        st.deepEqual(query.categories, { some: { json: 'toInject' } });
        st.equal(JSON.stringify(query.categories), '{"some":{"json":"toInject"}}', 'stringifies as a non-array');

        st.deepEqual(
            qs.parse('foo[__proto__][hidden]=value&foo[bar]=stuffs', { allowPrototypes: true }),
            {
                foo: {
                    bar: 'stuffs'
                }
            },
            'hidden values'
        );

        st.deepEqual(
            qs.parse('foo[__proto__][hidden]=value&foo[bar]=stuffs', { allowPrototypes: true, plainObjects: true }),
            {
                __proto__: null,
                foo: {
                    __proto__: null,
                    bar: 'stuffs'
                }
            },
            'hidden values: plain objects'
        );

        st.end();
    });

    t.test('a top-level dunder proto key is ignored', function (st) {
        var result = qs.parse('__proto__=a&b=c');
        st.deepEqual(result, { b: 'c' });
        st.equal(Object.getPrototypeOf(result), Object.prototype, 'keeps the default [[Prototype]]');

        var plainResult = qs.parse('__proto__=a&b=c', { plainObjects: true });
        st.deepEqual(Object.keys(plainResult), ['b'], 'plain objects: no own `__proto__` key');
        st.equal(Object.getPrototypeOf(plainResult), null, 'plain objects: keeps a null [[Prototype]]');

        var allowedResult = qs.parse('__proto__=a&__proto__=b', { allowPrototypes: true });
        st.deepEqual(Object.keys(allowedResult), [], 'allowPrototypes: no own `__proto__` key');
        st.equal(Object.getPrototypeOf(allowedResult), Object.prototype, 'allowPrototypes: keeps the default [[Prototype]]');

        var bothResult = qs.parse('__proto__=a&b=c', { allowPrototypes: true, plainObjects: true });
        st.deepEqual(Object.keys(bothResult), ['b'], 'allowPrototypes and plain objects: no own `__proto__` key');
        st.equal(Object.getPrototypeOf(bothResult), null, 'allowPrototypes and plain objects: keeps a null [[Prototype]]');

        st.end();
    });

    t.test('prototype keys in object input are ignored at depth 0', function (st) {
        st.deepEqual(qs.parse({ toString: 'x', a: 'b' }, { depth: 0 }), { a: 'b' });
        st.deepEqual(qs.parse({ toString: 'x', a: 'b' }, { depth: 0, allowPrototypes: true }), { toString: 'x', a: 'b' });

        st.end();
    });

    t.test('object-valued input with own `__proto__` does not mutate sub-object [[Prototype]]', function (st) {
        // JSON.parse creates own data `__proto__` properties (via CreateDataProperty),
        // which would trigger the Object.prototype.__proto__ accessor if merged via `acc[key] = value`.
        var out = qs.parse({
            'user[name]': 'alice',
            user: JSON.parse('{"__proto__":{"isAdmin":true}}')
        }, { allowPrototypes: false });

        st.equal(out.user.name, 'alice', 'name from bracket key is preserved');
        st.equal(out.user.isAdmin, undefined, 'attacker-controlled inherited property is not exposed');
        st.equal(Object.getPrototypeOf(out.user), Object.prototype, 'sub-object [[Prototype]] is unchanged');
        st.equal(Object.prototype.isAdmin, undefined, 'Object.prototype is not polluted');

        st.end();
    });

    var withOwnProto = function (value) {
        var obj = {};
        Object.defineProperty(obj, '__proto__', {
            configurable: true,
            enumerable: true,
            value: value,
            writable: true
        });
        return obj;
    };
    // node < 0.12 reads an own `__proto__` data property as `Object.prototype`, so it can not be copied by value
    var ownProtoIsReadable = withOwnProto(1).__proto__ === 1; // eslint-disable-line no-proto

    t.test('object-valued input with only an own `__proto__` does not mutate sub-object [[Prototype]]', function (st) {
        // `JSON.parse` in node < 0.12 sets the [[Prototype]] instead of creating an own `__proto__`
        var out = qs.parse({ user: withOwnProto({ isAdmin: true }) });

        st.equal(out.user.isAdmin, undefined, 'attacker-controlled inherited property is not exposed');
        st.equal(Object.getPrototypeOf(out.user), Object.prototype, 'sub-object [[Prototype]] is unchanged');
        st.equal(Object.prototype.isAdmin, undefined, 'Object.prototype is not polluted');

        var sibling = withOwnProto({ isAdmin: true });
        sibling.name = 'alice';
        var withSibling = qs.parse({ user: sibling });

        st.equal(withSibling.user.name, 'alice', 'sibling key is preserved');
        st.equal(withSibling.user.isAdmin, undefined, 'a sibling key does not hide an inherited property');
        st.equal(Object.getPrototypeOf(withSibling.user), Object.prototype, 'a sibling key does not change [[Prototype]]');

        st.end();
    });

    t.test('object-valued input keeps an own `__proto__` as a data property', { skip: !ownProtoIsReadable }, function (st) {
        var descriptor = function (value) {
            return {
                configurable: true,
                enumerable: true,
                value: value,
                writable: true
            };
        };

        st.deepEqual(
            Object.getOwnPropertyDescriptor(qs.parse({ user: withOwnProto({ isAdmin: true }) }).user, '__proto__'),
            descriptor({ isAdmin: true }),
            'an object value is stored as a data property'
        );
        st.deepEqual(
            Object.getOwnPropertyDescriptor(qs.parse({ user: withOwnProto('admin') }).user, '__proto__'),
            descriptor('admin'),
            'a primitive value is stored as a data property'
        );
        st.deepEqual(
            Object.getOwnPropertyDescriptor(qs.parse({ 'user[name]': 'alice', user: withOwnProto({ isAdmin: true }) }).user, '__proto__'),
            descriptor({ isAdmin: true }),
            'it survives a merge with a bracket key'
        );

        st.end();
    });

    t.test('an own `__proto__` on an input array stays a data property when the array overflows', { skip: !ownProtoIsReadable }, function (st) {
        var arr = ['q'];
        Object.defineProperty(arr, '__proto__', {
            configurable: true,
            enumerable: true,
            value: { isAdmin: true },
            writable: true
        });
        var result = qs.parse({ 'a[]': ['y', 'z'], a: arr }, { arrayLimit: 1 });

        st.deepEqual(
            Object.getOwnPropertyDescriptor(result.a, '__proto__'),
            { configurable: true, enumerable: true, value: { isAdmin: true }, writable: true },
            'it is stored as a data property'
        );
        st.equal(Object.getPrototypeOf(result.a), Object.prototype, 'the [[Prototype]] is unchanged');
        st.equal(result.a.isAdmin, undefined, 'nothing is inherited from it');

        st.end();
    });

    t.test('can return null objects', { skip: !hasProto }, function (st) {
        var expected = {
            __proto__: null,
            a: {
                __proto__: null,
                b: 'c',
                hasOwnProperty: 'd'
            }
        };
        st.deepEqual(qs.parse('a[b]=c&a[hasOwnProperty]=d', { plainObjects: true }), expected);
        st.deepEqual(qs.parse(null, { plainObjects: true }), { __proto__: null });
        var expectedArray = {
            __proto__: null,
            a: {
                __proto__: null,
                0: 'b',
                c: 'd'
            }
        };
        st.deepEqual(qs.parse('a[]=b&a[c]=d', { plainObjects: true }), expectedArray);
        st.end();
    });

    t.test('returns null objects for empty brackets when parseArrays is false', { skip: !hasProto }, function (st) {
        st.deepEqual(
            qs.parse('a[]=b', { parseArrays: false, plainObjects: true }),
            { __proto__: null, a: { __proto__: null, 0: 'b' } }
        );
        st.deepEqual(
            qs.parse('a[]=b&a[hasOwnProperty]=c', { parseArrays: false, plainObjects: true }),
            { __proto__: null, a: { __proto__: null, 0: 'b', hasOwnProperty: 'c' } },
            'prototype keys land on a null object'
        );
        st.end();
    });

    t.test('returns null objects for a copied object input', { skip: !hasProto }, function (st) {
        st.deepEqual(
            qs.parse({ a: { b: 'c' } }, { plainObjects: true }),
            { __proto__: null, a: { __proto__: null, b: 'c' } },
            'a nested input object is copied to a null object'
        );
        st.deepEqual(
            qs.parse({ a: [{ b: 'c' }] }, { plainObjects: true }),
            { __proto__: null, a: [{ __proto__: null, b: 'c' }] },
            'so is an object inside an input array'
        );

        var result = qs.parse({ a: { b: 'c' }, 'a[hasOwnProperty]': 'd' }, { plainObjects: true });
        st.deepEqual(
            result,
            { __proto__: null, a: { __proto__: null, b: 'c', hasOwnProperty: 'd' } },
            'prototype keys land on a null object'
        );
        st.equal(result.a.constructor, undefined, 'the copy inherits nothing');

        st.equal(
            Object.getPrototypeOf(qs.parse({ a: { b: 'c' } }).a),
            Object.prototype,
            'without plainObjects the copy is an ordinary object'
        );

        st.end();
    });

    t.test('can parse with custom encoding', function (st) {
        st.deepEqual(qs.parse('%8c%a7=%91%e5%8d%e3%95%7b', {
            decoder: function (str) {
                var reg = /%([0-9A-F]{2})/ig;
                var result = [];
                var parts = reg.exec(str);
                while (parts) {
                    result.push(parseInt(parts[1], 16));
                    parts = reg.exec(str);
                }
                return String(iconv.decode(SaferBuffer.from(result), 'shift_jis'));
            }
        }), { 県: '大阪府' });
        st.end();
    });

    t.test('receives the default decoder as a second argument', function (st) {
        st.plan(1);
        qs.parse('a', {
            decoder: function (str, defaultDecoder) {
                st.equal(defaultDecoder, utils.decode);
            }
        });
        st.end();
    });

    t.test('throws error with wrong decoder', function (st) {
        st['throws'](function () {
            qs.parse({}, { decoder: 'string' });
        }, new TypeError('Decoder has to be a function.'));
        st.end();
    });

    t.test('receives the format option as a fifth argument', function (st) {
        var formatsSeen = [];
        var decoder = function (str, defaultDecoder, charset, type, format) {
            formatsSeen[formatsSeen.length] = type + ':' + format;
            return defaultDecoder(str, defaultDecoder, charset, type, format);
        };

        qs.parse('a=b', { decoder: decoder });
        qs.parse('a=b&c', { decoder: decoder, format: 'RFC3986' });
        st.deepEqual(formatsSeen, [
            'key:undefined',
            'value:undefined',
            'key:RFC3986',
            'value:RFC3986',
            'key:RFC3986'
        ]);

        st.end();
    });

    t.test('throws if an invalid format is specified', function (st) {
        forEach(['foobar', null, 'rfc3986'], function (format) {
            st['throws'](
                function () { qs.parse('a=b', { format: format }); },
                new TypeError('Unknown format option provided.'),
                inspect(format) + ' is not a format'
            );
        });

        st.end();
    });

    t.test('keeps `+` literal with the RFC3986 format', function (st) {
        var options = { format: 'RFC3986' };

        st.deepEqual(qs.parse('a+b=c+d', options), { 'a+b': 'c+d' }, 'without an escape');
        st.deepEqual(qs.parse('a+b%21=c+d%2Be%20f', options), { 'a+b!': 'c+d+e f' }, 'with an escape');
        st.deepEqual(qs.parse('a+b=c+%E9', { charset: 'iso-8859-1', format: 'RFC3986' }), { 'a+b': 'c+é' }, 'in iso-8859-1');
        st.deepEqual(qs.parse('a+b', { format: 'RFC3986', strictNullHandling: true }), { 'a+b': null }, 'in a key without a value');
        st.deepEqual(qs.parse('a[b+c]=d+e', options), { a: { 'b+c': 'd+e' } }, 'in a nested key');
        st.deepEqual(qs.parse('a=b+c,d+e', { comma: true, format: 'RFC3986' }), { a: ['b+c', 'd+e'] }, 'in comma-separated values');
        st.deepEqual(
            qs.parse(qs.stringify({ 'a+b': 'c+d e' }), options),
            { 'a+b': 'c+d e' },
            'round trips `stringify` output'
        );

        st.end();
    });

    t.test('decodes `+` to a space with the RFC1738 and WHATWG formats', function (st) {
        forEach(['RFC1738', 'WHATWG'], function (format) {
            st.deepEqual(qs.parse('a+b=c+d%2Be', { format: format }), { 'a b': 'c d+e' }, format);
            st.deepEqual(qs.parse('a+b=c+%E9', { charset: 'iso-8859-1', format: format }), { 'a b': 'c é' }, format + ' in iso-8859-1');
        });

        st.end();
    });

    t.test('does not mutate the options argument', function (st) {
        var options = {};
        qs.parse('a[b]=true', options);
        st.deepEqual(options, {});
        st.end();
    });

    t.test('throws if an invalid charset is specified', function (st) {
        st['throws'](function () {
            qs.parse('a=b', { charset: 'foobar' });
        }, new TypeError('The charset option must be either utf-8, iso-8859-1, or undefined'));
        st.end();
    });

    t.test('parses an iso-8859-1 string if asked to', function (st) {
        st.deepEqual(qs.parse('%A2=%BD', { charset: 'iso-8859-1' }), { '¢': '½' });
        st.end();
    });

    var urlEncodedCheckmarkInUtf8 = '%E2%9C%93';
    var urlEncodedOSlashInUtf8 = '%C3%B8';
    var urlEncodedNumCheckmark = '%26%2310003%3B';
    var urlEncodedNumSmiley = '%26%239786%3B';

    t.test('prefers an utf-8 charset specified by the utf8 sentinel to a default charset of iso-8859-1', function (st) {
        st.deepEqual(qs.parse('utf8=' + urlEncodedCheckmarkInUtf8 + '&' + urlEncodedOSlashInUtf8 + '=' + urlEncodedOSlashInUtf8, { charsetSentinel: true, charset: 'iso-8859-1' }), { ø: 'ø' });
        st.end();
    });

    t.test('prefers an iso-8859-1 charset specified by the utf8 sentinel to a default charset of utf-8', function (st) {
        st.deepEqual(qs.parse('utf8=' + urlEncodedNumCheckmark + '&' + urlEncodedOSlashInUtf8 + '=' + urlEncodedOSlashInUtf8, { charsetSentinel: true, charset: 'utf-8' }), { 'Ã¸': 'Ã¸' });
        st.end();
    });

    t.test('does not require the utf8 sentinel to be defined before the parameters whose decoding it affects', function (st) {
        st.deepEqual(qs.parse('a=' + urlEncodedOSlashInUtf8 + '&utf8=' + urlEncodedNumCheckmark, { charsetSentinel: true, charset: 'utf-8' }), { a: 'Ã¸' });
        st.end();
    });

    t.test('ignores an utf8 sentinel with an unknown value', function (st) {
        st.deepEqual(qs.parse('utf8=foo&' + urlEncodedOSlashInUtf8 + '=' + urlEncodedOSlashInUtf8, { charsetSentinel: true, charset: 'utf-8' }), { ø: 'ø' });
        st.end();
    });

    t.test('uses the utf8 sentinel to switch to utf-8 when no default charset is given', function (st) {
        st.deepEqual(qs.parse('utf8=' + urlEncodedCheckmarkInUtf8 + '&' + urlEncodedOSlashInUtf8 + '=' + urlEncodedOSlashInUtf8, { charsetSentinel: true }), { ø: 'ø' });
        st.end();
    });

    t.test('uses the utf8 sentinel to switch to iso-8859-1 when no default charset is given', function (st) {
        st.deepEqual(qs.parse('utf8=' + urlEncodedNumCheckmark + '&' + urlEncodedOSlashInUtf8 + '=' + urlEncodedOSlashInUtf8, { charsetSentinel: true }), { 'Ã¸': 'Ã¸' });
        st.end();
    });

    t.test('recognizes the utf8 sentinel in either hex case', function (st) {
        st.deepEqual(qs.parse('utf8=%e2%9c%93&a=%C3%B8', { charsetSentinel: true, charset: 'iso-8859-1' }), { a: 'ø' }, 'lowercase utf-8 sentinel');
        st.deepEqual(qs.parse('utf8=%E2%9c%93&a=%C3%B8', { charsetSentinel: true, charset: 'iso-8859-1' }), { a: 'ø' }, 'mixed-case utf-8 sentinel');
        st.deepEqual(qs.parse('utf8=%26%2310003%3b&a=%F8', { charsetSentinel: true, charset: 'utf-8' }), { a: 'ø' }, 'lowercase iso-8859-1 sentinel');
        st.end();
    });

    t.test('passes the charset chosen by the utf8 sentinel to a custom decoder', function (st) {
        var seen = {};
        qs.parse('utf8=' + urlEncodedNumCheckmark + '&a=b', {
            charsetSentinel: true,
            decoder: function (str, defaultDecoder, charset, type) {
                seen[charset + '|' + type] = true;
                return defaultDecoder(str, defaultDecoder, charset);
            }
        });
        st.deepEqual(seen, { 'iso-8859-1|key': true, 'iso-8859-1|value': true });
        st.end();
    });

    t.test('treats a utf8 parameter as a normal key without charsetSentinel', function (st) {
        st.deepEqual(qs.parse('utf8=' + urlEncodedCheckmarkInUtf8 + '&a=b'), { utf8: '✓', a: 'b' });
        st.end();
    });

    t.test('interprets numeric entities in iso-8859-1 when `interpretNumericEntities`', function (st) {
        st.deepEqual(qs.parse('foo=' + urlEncodedNumSmiley, { charset: 'iso-8859-1', interpretNumericEntities: true }), { foo: '☺' });
        st.end();
    });

    t.test('interprets numeric entities above U+FFFF as surrogate pairs', function (st) {
        var options = { charset: 'iso-8859-1', interpretNumericEntities: true };
        st.deepEqual(qs.parse('foo=%26%23128512%3B', options), { foo: '\uD83D\uDE00' }, 'U+1F600, which a browser submits as `&#128512;` from an iso-8859-1 form');
        st.deepEqual(qs.parse('foo=%26%2365536%3B', options), { foo: '\uD800\uDC00' }, 'U+10000');
        st.deepEqual(qs.parse('foo=%26%231114111%3B', options), { foo: '\uDBFF\uDFFF' }, 'U+10FFFF');
        st.deepEqual(qs.parse('foo=%26%2365535%3B', options), { foo: '\uFFFF' }, 'U+FFFF is still one code unit');
        st.end();
    });

    t.test('interprets numeric entities above U+10FFFF as U+FFFD', function (st) {
        var options = { charset: 'iso-8859-1', interpretNumericEntities: true };
        st.deepEqual(qs.parse('foo=%26%231114112%3B', options), { foo: '\uFFFD' }, '0x110000, one past U+10FFFF');
        st.deepEqual(qs.parse('foo=%26%231114172%3B', options), { foo: '\uFFFD' }, '0x11003C does not wrap around to `<`');
        st.deepEqual(qs.parse('foo=%26%234294967356%3B', options), { foo: '\uFFFD' }, '2 ** 32 + 60 does not wrap around to `<`');
        st.deepEqual(qs.parse('foo=%26%2399999999999999999999%3B', options), { foo: '\uFFFD' }, 'a number too large to be exact');
        st.end();
    });

    t.test('interprets numeric entities in each value, but not in keys', function (st) {
        var options = { charset: 'iso-8859-1', interpretNumericEntities: true };
        st.deepEqual(qs.parse('a=' + urlEncodedNumSmiley + ',x', options), { a: '☺,x' }, 'a value with commas stays one string without `comma`');
        st.deepEqual(qs.parse('a' + urlEncodedNumSmiley + '=x', options), { 'a&#9786;': 'x' }, 'keys are not interpreted');
        st.deepEqual(qs.parse('a[]=' + urlEncodedNumSmiley + '&a[]=x', options), { a: ['☺', 'x'] }, 'bracket array values');
        st.deepEqual(qs.parse('a=' + urlEncodedNumSmiley + '&a=x', options), { a: ['☺', 'x'] }, 'repeated key values');
        st.deepEqual(qs.parse('a[b]=' + urlEncodedNumSmiley, options), { a: { b: '☺' } }, 'nested key values');
        st.deepEqual(
            qs.parse('utf8=%26%2310003%3B&a=' + urlEncodedNumSmiley, { charsetSentinel: true, interpretNumericEntities: true }),
            { a: '☺' },
            'an iso-8859-1 charset sentinel enables interpretation'
        );
        st.deepEqual(qs.parse('a=' + urlEncodedNumSmiley + ',x', { charset: 'iso-8859-1', comma: true }), { a: ['&#9786;', 'x'] }, '`comma` splits without `interpretNumericEntities`');
        st.end();
    });

    t.test('handles a custom decoder returning `null`, in the `iso-8859-1` charset, when `interpretNumericEntities`', function (st) {
        st.deepEqual(qs.parse('foo=&bar=' + urlEncodedNumSmiley, {
            charset: 'iso-8859-1',
            decoder: function (str, defaultDecoder, charset) {
                return str ? defaultDecoder(str, defaultDecoder, charset) : null;
            },
            interpretNumericEntities: true
        }), { foo: null, bar: '☺' });
        st.end();
    });

    t.test('handles a custom decoder returning `null`, with a string key of `null`', function (st) {
        st.deepEqual(
            qs.parse('null=1&ToNull=2', {
                decoder: function (str, defaultDecoder, charset) {
                    return str === 'ToNull' ? null : defaultDecoder(str, defaultDecoder, charset);
                }
            }),
            { 'null': '1' },
            '"null" key is not overridden by `null` decoder result'
        );

        st.end();
    });

    t.test('a decoder that returns null for a key without a value drops the parameter', function (st) {
        var decoder = function (str, defaultDecoder, charset) {
            return str === 'drop' ? null : defaultDecoder(str, defaultDecoder, charset);
        };

        st.deepEqual(qs.parse('a=b&drop&c', { decoder: decoder }), { a: 'b', c: '' });
        st.deepEqual(qs.parse('a=b&drop&c', { decoder: decoder, strictNullHandling: true }), { a: 'b', c: null });

        st.end();
    });

    t.test('a decoder that returns null for a key does not reuse the previous value', function (st) {
        var options = {
            arrayLimit: -1,
            charset: 'iso-8859-1',
            comma: true,
            decoder: function (str, defaultDecoder, charset, type) {
                return str ? defaultDecoder(str, defaultDecoder, charset, type) : null;
            },
            interpretNumericEntities: true,
            plainObjects: true
        };

        st.deepEqual(
            qs.parse('a=b,c&=x', options),
            { __proto__: null, a: { __proto__: null, 0: 'b', 1: 'c' } },
            'the parameter is dropped without converting the previous null-prototype value to a string'
        );

        st.end();
    });

    t.test('does not interpret numeric entities in iso-8859-1 when `interpretNumericEntities` is absent', function (st) {
        st.deepEqual(qs.parse('foo=' + urlEncodedNumSmiley, { charset: 'iso-8859-1' }), { foo: '&#9786;' });
        st.end();
    });

    t.test('does not interpret numeric entities when the charset is utf-8, even when `interpretNumericEntities`', function (st) {
        st.deepEqual(qs.parse('foo=' + urlEncodedNumSmiley, { charset: 'utf-8', interpretNumericEntities: true }), { foo: '&#9786;' });
        st.end();
    });

    t.test('interprets surrogate-half numeric entities as code units, so iso-8859-1 output from older `stringify` versions still round-trips', function (st) {
        var options = { charset: 'iso-8859-1', interpretNumericEntities: true };
        st.deepEqual(qs.parse('foo=%26%2355357%3B%26%2356832%3B', options), { foo: '😀' }, 'a surrogate pair of entities decodes to U+1F600');
        st.deepEqual(qs.parse('foo=%26%2355357%3B', options), { foo: '�' }, 'a lone high surrogate entity decodes to U+FFFD');
        st.end();
    });

    t.test('a numeric entity for a lone surrogate half decodes to U+FFFD', function (st) {
        var options = { charset: 'iso-8859-1', interpretNumericEntities: true };
        st.deepEqual(qs.parse('x=%26%2355296%3B', options), { x: '�' }, 'the lowest high surrogate');
        st.deepEqual(qs.parse('x=%26%2356319%3B', options), { x: '�' }, 'the highest high surrogate');
        st.deepEqual(qs.parse('x=%26%2356320%3B', options), { x: '�' }, 'the lowest low surrogate');
        st.deepEqual(qs.parse('x=%26%2357343%3B', options), { x: '�' }, 'the highest low surrogate');
        st.deepEqual(qs.parse('x=a%26%2355357%3Bz', options), { x: 'a�z' }, 'a high surrogate followed by text');
        st.deepEqual(qs.parse('x=%26%2356832%3B%26%2355357%3B', options), { x: '��' }, 'a low surrogate before a high one');
        st.deepEqual(qs.parse('x=%26%2356320%3B%26%2356320%3B', options), { x: '��' }, 'two low surrogates');
        st.deepEqual(qs.parse('x=%26%2356319%3B%26%2356320%3B', options), { x: '􏰀' }, 'the highest high surrogate and the lowest low one form a pair');
        st.deepEqual(qs.parse('x=%26%2355357%3B%26%2355357%3B%26%2356832%3B', options), { x: '�😀' }, 'a high surrogate before a pair');
        st.deepEqual(qs.parse('x=%26%2355357%3B%26%2356832%3B%26%2356832%3B', options), { x: '😀�' }, 'a low surrogate after a pair');
        st.deepEqual(qs.parse('x=%26%2355357%3B%26%2365%3B', options), { x: '�A' }, 'a high surrogate before another entity');
        st.deepEqual(qs.parse('x=%26%2355357%3B%26%2356832%3B%26%2365%3B', options), { x: '😀A' }, 'the entity after a pair still decodes');
        st.deepEqual(
            qs.parse('x=%26%2355357%3B,%26%2356832%3B', { charset: 'iso-8859-1', comma: true, interpretNumericEntities: true }),
            { x: ['�', '�'] },
            'halves in separate comma-separated values do not pair'
        );
        st.deepEqual(
            qs.parse('utf8=%26%2310003%3B&x=%26%2355296%3B', { charsetSentinel: true, interpretNumericEntities: true }),
            { x: '�' },
            'also when the charset sentinel selects iso-8859-1'
        );
        st.end();
    });

    t.test('surrogate-pair numeric entities decode wherever they appear', function (st) {
        var options = { charset: 'iso-8859-1', interpretNumericEntities: true };
        st.deepEqual(
            qs.parse('foo=%26%2355357%3B%26%2356832%3B%26%2355357%3B%26%2356832%3B', options),
            { foo: '😀😀' },
            'two pairs in a row'
        );
        st.deepEqual(qs.parse('foo=%26%2355357%3B%26%2356832%3Bx', options), { foo: '😀x' }, 'a pair before text');
        st.deepEqual(qs.parse('foo=x%26%2355357%3B%26%2356832%3B', options), { foo: 'x😀' }, 'a pair after text');
        st.deepEqual(
            qs.parse('foo=a%26%2355357%3B%26%2356832%3Bb%26%2355296%3B%26%2357343%3Bc', options),
            { foo: 'a😀b𐏿c' },
            'the lowest high surrogate and the highest low surrogate form a pair'
        );
        st.deepEqual(
            qs.parse('foo=%26%2355357%3B%26%2356832%3B,%26%2355357%3B%26%2356832%3B', { charset: 'iso-8859-1', comma: true, interpretNumericEntities: true }),
            { foo: ['😀', '😀'] },
            'a pair in each comma-separated value'
        );
        st.end();
    });

    t.test('interpretNumericEntities preserves comma arrays in iso charset', function (st) {
        st.deepEqual(
            qs.parse('b&a[]=1,' + urlEncodedNumSmiley, { comma: true, charset: 'iso-8859-1', interpretNumericEntities: true }),
            { b: '', a: [['1', '☺']] }
        );

        st.end();
    });

    t.test('interprets numeric entities per comma-separated value', function (st) {
        var options = { comma: true, charset: 'iso-8859-1', interpretNumericEntities: true };
        st.deepEqual(qs.parse('a=b,c', options), { a: ['b', 'c'] });
        st.deepEqual(qs.parse('a=' + urlEncodedNumSmiley + ',%26%239786%3B', options), { a: ['☺', '☺'] });
        st.deepEqual(qs.parse('a=%26%2344%3B,b%2Cc', options), { a: [',', 'b,c'] });
        st.deepEqual(qs.parse('a=,b,', options), { a: ['', 'b', ''] });
        st.deepEqual(qs.parse('a=b,c&a=d,e', options), { a: ['b', 'c', 'd', 'e'] });
        st.deepEqual(qs.parse('a[]=b,c&a[]=d,e', options), { a: [['b', 'c'], ['d', 'e']] });
        st.deepEqual(qs.parse('a[0]=b,c', options), { a: [['b', 'c']] });
        st.deepEqual(qs.parse('utf8=%26%2310003%3B&a=b,' + urlEncodedNumSmiley, {
            comma: true,
            charsetSentinel: true,
            interpretNumericEntities: true
        }), { a: ['b', '☺'] });
        st.deepEqual(qs.parse('a=b,c,d', {
            comma: true,
            charset: 'iso-8859-1',
            interpretNumericEntities: true,
            arrayLimit: 2
        }), { a: { 0: 'b', 1: 'c', 2: 'd' } });
        st['throws'](function () {
            qs.parse('a=b,c,d', {
                comma: true,
                charset: 'iso-8859-1',
                interpretNumericEntities: true,
                arrayLimit: 2,
                throwOnLimitExceeded: true
            });
        }, RangeError);
        st.end();
    });

    t.test('removes `undefined` decoder results from arrays of a key without brackets', function (st) {
        var options = {
            decoder: function (str, defaultDecoder, charset, type) {
                return type === 'value' && str === 'x' ? void undefined : defaultDecoder(str, defaultDecoder, charset);
            }
        };
        st.deepEqual(qs.parse('a=1&a=x&a=2', options), { a: ['1', '2'] }, 'duplicate keys');
        st.deepEqual(qs.parse('a=1,x,2', utils.assign({ comma: true }, options)), { a: ['1', '2'] }, 'comma');
        st.deepEqual(qs.parse('a=1&a=x&a=2', utils.assign({ allowSparse: true }, options)), { a: ['1', void undefined, '2'] }, 'allowSparse keeps them');

        st.end();
    });

    t.test('preserves falsy decoder results inside comma arrays', function (st) {
        st.deepEqual(qs.parse('a=null,0,false,' + urlEncodedNumSmiley, {
            comma: true,
            charset: 'iso-8859-1',
            interpretNumericEntities: true,
            decoder: function (str, defaultDecoder, charset, type) {
                if (type === 'value') {
                    if (str === 'null') {
                        return null;
                    }
                    if (str === '0') {
                        return 0;
                    }
                    if (str === 'false') {
                        return false;
                    }
                }
                return defaultDecoder(str, defaultDecoder, charset, type);
            }
        }), { a: [null, 0, false, '☺'] });
        st.end();
    });

    t.test('does not interpret %uXXXX syntax in iso-8859-1 mode', function (st) {
        st.deepEqual(qs.parse('%u263A=%u263A', { charset: 'iso-8859-1' }), { '%u263A': '%u263A' });
        st.end();
    });

    t.test('allows for decoding keys and values differently', function (st) {
        var decoder = function (str, defaultDecoder, charset, type) {
            if (type === 'key') {
                return defaultDecoder(str, defaultDecoder, charset, type).toLowerCase();
            }
            if (type === 'value') {
                return defaultDecoder(str, defaultDecoder, charset, type).toUpperCase();
            }
            throw 'this should never happen! type: ' + type;
        };

        st.deepEqual(qs.parse('KeY=vAlUe', { decoder: decoder }), { key: 'VALUE' });

        var noopDecoder = function () { return 'x'; };
        noopDecoder();
        st['throws'](
            function () { decoder('x', noopDecoder, 'utf-8', 'unknown'); },
            'this should never happen! type: unknown',
            'decoder throws for unexpected type'
        );

        st.end();
    });

    t.test('parameter limit tests', function (st) {
        st.test('does not throw error when within parameter limit', function (sst) {
            var result = qs.parse('a=1&b=2&c=3', { parameterLimit: 5, throwOnLimitExceeded: true });
            sst.deepEqual(result, { a: '1', b: '2', c: '3' }, 'parses without errors');
            sst.end();
        });

        st.test('throws error when throwOnLimitExceeded is present but not boolean', function (sst) {
            sst['throws'](
                function () {
                    qs.parse('a=1&b=2&c=3&d=4&e=5&f=6', { parameterLimit: 3, throwOnLimitExceeded: 'true' });
                },
                new TypeError('`throwOnLimitExceeded` option must be a boolean'),
                'throws error when throwOnLimitExceeded is present and not boolean'
            );
            sst.end();
        });

        st.test('throws error when parameter limit exceeded', function (sst) {
            sst['throws'](
                function () {
                    qs.parse('a=1&b=2&c=3&d=4&e=5&f=6', { parameterLimit: 3, throwOnLimitExceeded: true });
                },
                new RangeError('Parameter limit exceeded. Only 3 parameters allowed.'),
                'throws error when parameter limit is exceeded'
            );

            sst['throws'](
                function () {
                    qs.parse('a=1&b=2', { parameterLimit: 1, throwOnLimitExceeded: true });
                },
                new RangeError('Parameter limit exceeded. Only 1 parameter allowed.'),
                'throws error with singular "parameter" when parameterLimit is 1'
            );
            sst.end();
        });

        st.test('silently truncates when throwOnLimitExceeded is not given', function (sst) {
            var result = qs.parse('a=1&b=2&c=3&d=4&e=5', { parameterLimit: 3 });
            sst.deepEqual(result, { a: '1', b: '2', c: '3' }, 'parses and truncates silently');
            sst.end();
        });

        st.test('silently truncates when parameter limit exceeded without error', function (sst) {
            var result = qs.parse('a=1&b=2&c=3&d=4&e=5', { parameterLimit: 3, throwOnLimitExceeded: false });
            sst.deepEqual(result, { a: '1', b: '2', c: '3' }, 'parses and truncates silently');
            sst.end();
        });

        st.test('does not throw with exactly parameterLimit parameters', function (sst) {
            sst.deepEqual(qs.parse('a=1&b=2', { parameterLimit: 2, throwOnLimitExceeded: true }), { a: '1', b: '2' });
            sst.end();
        });

        st.test('allows unlimited parameters when parameterLimit set to Infinity', function (sst) {
            var result = qs.parse('a=1&b=2&c=3&d=4&e=5&f=6', { parameterLimit: Infinity });
            sst.deepEqual(result, { a: '1', b: '2', c: '3', d: '4', e: '5', f: '6' }, 'parses all parameters without truncation');
            sst.end();
        });

        st.test('allows unlimited parameters when parameterLimit is Infinity and throwOnLimitExceeded is true', function (sst) {
            var result = qs.parse('a=1&b=2&c=3&d=4&e=5&f=6', { parameterLimit: Infinity, throwOnLimitExceeded: true });
            sst.deepEqual(result, { a: '1', b: '2', c: '3', d: '4', e: '5', f: '6' }, 'parses all parameters without truncation or throwing');
            sst.end();
        });

        st.test('does not count empty segments toward the parameter limit', function (sst) {
            sst.deepEqual(qs.parse('&a=1&b=2', { parameterLimit: 2 }), { a: '1', b: '2' }, 'a leading delimiter does not take a slot');
            sst.deepEqual(qs.parse('a=1&&b=2', { parameterLimit: 2 }), { a: '1', b: '2' }, 'a repeated delimiter does not take a slot');
            sst.deepEqual(qs.parse('a=1&b=2&', { parameterLimit: 2 }), { a: '1', b: '2' }, 'a trailing delimiter does not take a slot');
            sst.end();
        });

        st.test('does not count empty segments toward the limit that throws', function (sst) {
            sst.deepEqual(qs.parse('&a=1&&b=2&', { parameterLimit: 2, throwOnLimitExceeded: true }), { a: '1', b: '2' }, 'empty segments are not parameters');
            sst.end();
        });

        st.test('still counts parameters past the limit when empty segments are present', function (sst) {
            sst.deepEqual(qs.parse('&a=1&&b=2&c=3', { parameterLimit: 2 }), { a: '1', b: '2' }, 'a third parameter is still dropped');
            sst['throws'](
                function () {
                    qs.parse('&a=1&&b=2&c=3', { parameterLimit: 2, throwOnLimitExceeded: true });
                },
                new RangeError('Parameter limit exceeded. Only 2 parameters allowed.'),
                'a third parameter still throws'
            );
            sst.end();
        });

        st.test('does not count empty segments toward the default parameter limit', function (sst) {
            var empties = new Array(1001).join('&');
            sst.deepEqual(qs.parse(empties + 'a=1'), { a: '1' }, 'a parameter after 1000 empty segments is still parsed');
            sst.end();
        });

        st.test('does not count empty segments toward the parameter limit with an alternative delimiter', function (sst) {
            sst.deepEqual(qs.parse(';a=1;;b=2;', { delimiter: ';', parameterLimit: 2 }), { a: '1', b: '2' }, 'string delimiter');
            sst.deepEqual(qs.parse('a=1;;b=2;', { delimiter: /[;,] */, parameterLimit: 2 }), { a: '1', b: '2' }, 'RegExp delimiter');
            sst.end();
        });

        st.test('keeps a RegExp delimiter flags when scanning for it', function (sst) {
            sst.deepEqual(qs.parse('a=1XXb=2', { delimiter: /x/i, parameterLimit: 2 }), { a: '1', b: '2' }, 'case-insensitive');
            sst.deepEqual(qs.parse('a=1;;b=2', { delimiter: new RegExp(';', 'y'), parameterLimit: 2 }), { a: '1', b: '2' }, 'sticky');
            sst.deepEqual(qs.parse('a=1\n\nb=2', { delimiter: /\n/m, parameterLimit: 2 }), { a: '1', b: '2' }, 'multiline');
            sst.deepEqual(qs.parse('a=1;;b=2', { delimiter: new RegExp('[;]', 'u'), parameterLimit: 2 }), { a: '1', b: '2' }, 'unicode');
            sst.deepEqual(qs.parse('a=1\n\nb=2', { delimiter: new RegExp('\\n', 's'), parameterLimit: 2 }), { a: '1', b: '2' }, 'dotAll');
            var supportsUnicodeSets = false;
            try {
                supportsUnicodeSets = new RegExp('[;]', 'v').unicodeSets === true;
            } catch (e) { /**/ }
            if (supportsUnicodeSets) {
                sst.deepEqual(qs.parse('a=1;;b=2', { delimiter: new RegExp('[[;]]', 'v'), parameterLimit: 2 }), { a: '1', b: '2' }, 'unicodeSets');
            }
            sst.end();
        });

        st.test('parses without a limit exactly as before', function (sst) {
            sst.deepEqual(qs.parse('&a=1&&b=2&'), { a: '1', b: '2' }, 'the default limit ignores empty segments');
            sst.deepEqual(qs.parse('&a=1&&b=2&', { parameterLimit: Infinity }), { a: '1', b: '2' }, 'Infinity ignores empty segments');
            sst.deepEqual(qs.parse('ab', { delimiter: '', parameterLimit: 2 }), { a: '', b: '' }, 'an empty string delimiter splits every character');
            sst.end();
        });

        st.end();
    });

    t.test('array limit tests', function (st) {
        st.test('does not throw error when array is within limit', function (sst) {
            var result = qs.parse('a[]=1&a[]=2&a[]=3', { arrayLimit: 5, throwOnLimitExceeded: true });
            sst.deepEqual(result, { a: ['1', '2', '3'] }, 'parses array without errors');
            sst.end();
        });

        st.test('throws error when throwOnLimitExceeded is present but not boolean for array limit', function (sst) {
            sst['throws'](
                function () {
                    qs.parse('a[]=1&a[]=2&a[]=3&a[]=4', { arrayLimit: 3, throwOnLimitExceeded: 'true' });
                },
                new TypeError('`throwOnLimitExceeded` option must be a boolean'),
                'throws error when throwOnLimitExceeded is present and not boolean for array limit'
            );
            sst.end();
        });

        st.test('throws error when array limit exceeded', function (sst) {
            // 4 elements exceeds limit of 3
            sst['throws'](
                function () {
                    qs.parse('a[]=1&a[]=2&a[]=3&a[]=4', { arrayLimit: 3, throwOnLimitExceeded: true });
                },
                new RangeError('Array limit exceeded. Only 3 elements allowed in an array.'),
                'throws error when array limit is exceeded'
            );
            sst.end();
        });

        st.test('zero and negative arrayLimit allow non-array values', function (sst) {
            forEach([0, -1], function (arrayLimit) {
                var options = { arrayLimit: arrayLimit, throwOnLimitExceeded: true };
                var label = 'arrayLimit ' + arrayLimit;
                sst.deepEqual(qs.parse('a=b&c[d]=e', options), { a: 'b', c: { d: 'e' } }, label + ': query string fields');
                sst.deepEqual(qs.parse('a=b', { arrayLimit: arrayLimit, throwOnLimitExceeded: true, comma: true }), { a: 'b' }, label + ': a value without commas when comma is enabled');
                sst.deepEqual(qs.parse({ a: 'b', 'c[d]': 'e' }, options), { a: 'b', c: { d: 'e' } }, label + ': object input fields');
                sst.deepEqual(qs.parse({ a: [] }, options), { a: [] }, label + ': an empty input array has no elements');
                sst.deepEqual(
                    qs.parse('a=b&a=c', { arrayLimit: arrayLimit, throwOnLimitExceeded: true, duplicates: 'last' }),
                    { a: 'c' },
                    label + ': replacing a duplicate does not create an array'
                );
                sst.deepEqual(
                    qs.parse('a[]=', { arrayLimit: arrayLimit, throwOnLimitExceeded: true, allowEmptyArrays: true }),
                    { a: [] },
                    label + ': an empty array has no elements to exceed the limit'
                );
                sst.deepEqual(qs.parse({ a: ['b'] }, options), { a: ['b'] }, label + ': an array value in object input is left as-is');
                sst.deepEqual(qs.parse({ 'a[b]': ['x'] }, options), { a: { b: ['x'] } }, label + ': an array value under a nested key in object input is left as-is');
                sst.deepEqual(qs.parse('a.b=c', { arrayLimit: arrayLimit, throwOnLimitExceeded: true, allowDots: true }), { a: { b: 'c' } }, label + ': dotted keys');
                sst.deepEqual(
                    qs.parse('a=b&a=c', { arrayLimit: arrayLimit, throwOnLimitExceeded: true, duplicates: 'first' }),
                    { a: 'b' },
                    label + ': keeping the first duplicate does not create an array'
                );
                sst.deepEqual(
                    qs.parse('a[]=b', { arrayLimit: arrayLimit, throwOnLimitExceeded: true, parseArrays: false }),
                    { a: { 0: 'b' } },
                    label + ': array syntax with parseArrays false does not create an array'
                );
            });
            sst.end();
        });

        st.test('does not throw when at limit', function (sst) {
            // 3 elements = limit of 3, should not throw
            var result = qs.parse('a[]=1&a[]=2&a[]=3', { arrayLimit: 3, throwOnLimitExceeded: true });
            sst.ok(Array.isArray(result.a), 'result is an array');
            sst.deepEqual(result.a, ['1', '2', '3'], 'all values present');
            sst.end();
        });

        st.test('zero and negative arrayLimit', function (sst) {
            forEach([0, -1], function (arrayLimit) {
                var options = { arrayLimit: arrayLimit };
                var throwOptions = { arrayLimit: arrayLimit, throwOnLimitExceeded: true };
                var label = 'arrayLimit ' + arrayLimit;

                sst.deepEqual(qs.parse('a=b&c[d]=e', options), { a: 'b', c: { d: 'e' } }, label + ': scalar and object fields are unaffected');
                sst.deepEqual(qs.parse('a[]=b', options), { a: { 0: 'b' } }, label + ': a bracket array becomes an object');
                sst.deepEqual(qs.parse('a[]=b&a[]=c', options), { a: { 0: 'b', 1: 'c' } }, label + ': a multi-element bracket array becomes an object');
                sst.deepEqual(qs.parse('a[0]=b', options), { a: { 0: 'b' } }, label + ': an indexed array becomes an object');
                sst.deepEqual(qs.parse('a=b&a=c', options), { a: { 0: 'b', 1: 'c' } }, label + ': combined duplicates become an object');
                sst.deepEqual(qs.parse('a[]=', options), { a: { 0: '' } }, label + ': an empty-string element still counts as an element');
                sst.deepEqual(qs.parse('a[]=', { arrayLimit: arrayLimit, allowEmptyArrays: true }), { a: [] }, label + ': an empty array has no elements');
                sst.deepEqual(qs.parse({ 'a[]': 'b' }, options), { a: { 0: 'b' } }, label + ': a bracket key in object input becomes an object');
                sst.deepEqual(qs.parse({ a: ['b'] }, options), { a: ['b'] }, label + ': an array value in object input is left as-is');
                sst.deepEqual(qs.parse({ a: [] }, options), { a: [] }, label + ': an empty array value in object input is left as-is');

                var error = arrayLimit === 0
                    ? new RangeError('Array limit exceeded. Only 0 elements allowed in an array.')
                    : RangeError;
                sst['throws'](function () { qs.parse('a[]=b', throwOptions); }, error, label + ': throws on a bracket array');
                sst['throws'](function () { qs.parse('a[0]=b', throwOptions); }, error, label + ': throws on an indexed array');
                sst['throws'](function () { qs.parse('a=b&a=c', throwOptions); }, error, label + ': throws on combined duplicates');
                sst['throws'](function () { qs.parse('a[]=', throwOptions); }, error, label + ': throws on an empty-string element');
                sst['throws'](function () { qs.parse({ 'a[]': 'b' }, throwOptions); }, error, label + ': throws on a bracket key in object input');
            });

            sst.end();
        });

        st.test('zero and negative arrayLimit with comma', function (sst) {
            forEach([0, -1], function (arrayLimit) {
                var options = { arrayLimit: arrayLimit, comma: true };
                var throwOptions = { arrayLimit: arrayLimit, comma: true, throwOnLimitExceeded: true };
                var label = 'arrayLimit ' + arrayLimit;

                sst.deepEqual(qs.parse('a=b', options), { a: 'b' }, label + ': a value without commas is unaffected');
                sst.deepEqual(qs.parse('a=b,c', options), { a: { 0: 'b', 1: 'c' } }, label + ': a comma value becomes an object');
                sst.deepEqual(qs.parse('a[]=b,c', options), { a: { 0: ['b', 'c'] } }, label + ': a bracket array holding a comma group becomes an object');
                sst.deepEqual(qs.parse('a[0]=b,c', options), { a: { 0: { 0: 'b', 1: 'c' } } }, label + ': an indexed comma group becomes an object');

                var error = arrayLimit === 0
                    ? new RangeError('Array limit exceeded. Only 0 elements allowed in an array.')
                    : RangeError;
                sst['throws'](function () { qs.parse('a=b,c', throwOptions); }, error, label + ': throws on a comma value');
                sst['throws'](function () { qs.parse('a[]=b,c', throwOptions); }, error, label + ': throws on a comma group under `[]=`');
                sst['throws'](function () { qs.parse('a[0]=b,c', throwOptions); }, error, label + ': throws on an indexed comma group');
            });

            sst.end();
        });

        st.test('converts array to object if length is greater than limit', function (sst) {
            var result = qs.parse('a[1]=1&a[2]=2&a[3]=3&a[4]=4&a[5]=5&a[6]=6', { arrayLimit: 5 });

            sst.deepEqual(result, { a: { 1: '1', 2: '2', 3: '3', 4: '4', 5: '5', 6: '6' } }, 'parses into object if array length is greater than limit');
            sst.end();
        });

        st.test('throws error when indexed notation exceeds arrayLimit with throwOnLimitExceeded', function (sst) {
            sst['throws'](
                function () {
                    qs.parse('a[1001]=b', { arrayLimit: 1000, throwOnLimitExceeded: true });
                },
                new RangeError('Array limit exceeded. Only 1000 elements allowed in an array.'),
                'throws error for a single index exceeding arrayLimit'
            );

            sst['throws'](
                function () {
                    qs.parse('a[0]=1&a[1]=2&a[2]=3&a[10]=4', { arrayLimit: 6, throwOnLimitExceeded: true, allowSparse: true });
                },
                new RangeError('Array limit exceeded. Only 6 elements allowed in an array.'),
                'throws error when a sparse index exceeds arrayLimit'
            );

            sst['throws'](
                function () {
                    qs.parse('a[2]=b', { arrayLimit: 1, throwOnLimitExceeded: true });
                },
                new RangeError('Array limit exceeded. Only 1 element allowed in an array.'),
                'throws error with singular "element" when arrayLimit is 1'
            );

            sst.end();
        });

        st.test('does not throw for indexed notation within arrayLimit with throwOnLimitExceeded', function (sst) {
            var result = qs.parse('a[4]=b', { arrayLimit: 5, throwOnLimitExceeded: true, allowSparse: true });
            sst.ok(Array.isArray(result.a), 'result is an array');
            sst.equal(result.a.length, 5, 'array has correct length');
            sst.equal(result.a[4], 'b', 'value at index 4 is correct');
            sst.end();
        });

        st.test('silently converts to object for indexed notation exceeding arrayLimit without throwOnLimitExceeded', function (sst) {
            var result = qs.parse('a[1001]=b', { arrayLimit: 1000 });
            sst.deepEqual(result, { a: { 1001: 'b' } }, 'converts to object without throwing');
            sst.end();
        });

        st.test('throws when duplicate bracket keys exceed arrayLimit with throwOnLimitExceeded', function (sst) {
            sst['throws'](
                function () {
                    qs.parse('a[]=1&a[]=2&a[]=3&a[]=4&a[]=5&a[]=6', { arrayLimit: 5, throwOnLimitExceeded: true });
                },
                new RangeError('Array limit exceeded. Only 5 elements allowed in an array.'),
                'throws error when duplicate bracket notation exceeds array limit'
            );
            sst.end();
        });

        st.test('throws when cumulative comma + duplicate-key combine exceeds arrayLimit', function (sst) {
            sst['throws'](
                function () {
                    qs.parse('a=1,2,3&a=4,5,6', { comma: true, arrayLimit: 5, throwOnLimitExceeded: true });
                },
                new RangeError('Array limit exceeded. Only 5 elements allowed in an array.'),
                'throws when comma groups within the limit cumulatively exceed it across duplicate keys'
            );

            sst['throws'](
                function () {
                    qs.parse('a=v,v,v,v,v&a=v,v,v,v,v&a=v,v,v,v,v', { comma: true, arrayLimit: 5, throwOnLimitExceeded: true });
                },
                new RangeError('Array limit exceeded. Only 5 elements allowed in an array.'),
                'throws on a subsequent part once the cumulative array is already over the limit'
            );
            sst.end();
        });

        st.test('throws when plain duplicate keys combine past arrayLimit at the boundary', function (sst) {
            sst['throws'](
                function () { qs.parse('a=x&a=y', { arrayLimit: 1, throwOnLimitExceeded: true }); },
                new RangeError('Array limit exceeded. Only 1 element allowed in an array.'),
                'duplicate scalar keys'
            );

            sst['throws'](
                function () { qs.parse('a[]=x&a[]=y', { arrayLimit: 1, throwOnLimitExceeded: true }); },
                new RangeError('Array limit exceeded. Only 1 element allowed in an array.'),
                'duplicate bracket keys'
            );
            sst.end();
        });

        st.test('throws when mixed index and key notation merge past arrayLimit', function (sst) {
            sst['throws'](
                function () { qs.parse('a=x&a[0]=y', { arrayLimit: 1, throwOnLimitExceeded: true }); },
                new RangeError('Array limit exceeded. Only 1 element allowed in an array.'),
                'scalar then index that overflows on merge'
            );

            sst['throws'](
                function () { qs.parse('a[0]=1&a[1]=2&a=3', { arrayLimit: 1, throwOnLimitExceeded: true }); },
                new RangeError('Array limit exceeded. Only 1 element allowed in an array.'),
                'indexed array then scalar that overflows on merge'
            );
            sst.end();
        });

        st.test('enforces arrayLimit on merge at the boundary, consistently with combine', function (sst) {
            sst['throws'](
                function () { qs.parse('a[0]=x&a=y', { arrayLimit: 1, throwOnLimitExceeded: true }); },
                new RangeError('Array limit exceeded. Only 1 element allowed in an array.'),
                'a trailing scalar merged into an at-limit array throws'
            );
            sst.deepEqual(
                qs.parse('a[0]=x&a=y', { arrayLimit: 1 }),
                { a: { 0: 'x', 1: 'y' } },
                'and converts to an overflow object without throwOnLimitExceeded'
            );

            sst['throws'](
                function () { qs.parse('a[0]=x&a[]=y', { arrayLimit: 1, throwOnLimitExceeded: true }); },
                new RangeError('Array limit exceeded. Only 1 element allowed in an array.'),
                'mixed index and bracket notation merged past the limit throws'
            );
            sst.deepEqual(
                qs.parse('a[0]=x&a[]=y', { arrayLimit: 1 }),
                { a: { 0: 'x', 1: 'y' } },
                'mixed index and bracket notation converts like duplicate-bracket combine'
            );

            sst.end();
        });

        st.test('counts the elements of a sparse indexed array on merge, not its holes', function (sst) {
            sst.deepEqual(qs.parse('a[]=new&a[19]=19&a[0]=0'), { a: ['new', '19', '0'] }, 'an array merged into a sparse array');
            sst.deepEqual(qs.parse('a[]=new&a[19]=19&a[0]=0', { throwOnLimitExceeded: true }), { a: ['new', '19', '0'] }, 'and it does not throw');
            sst.deepEqual(qs.parse('a[0]=w&a[19]=x&a[]=y'), { a: ['w', 'x', 'y'] }, 'a bracket value appended after a high index');
            sst.deepEqual(qs.parse('a[19]=x&a=y'), { a: ['x', 'y'] }, 'a scalar merged into a sparse array');
            sst.deepEqual(qs.parse('a[19]=x&a=y', { throwOnLimitExceeded: true }), { a: ['x', 'y'] }, 'and it does not throw');
            sst['throws'](
                function () { qs.parse('a=y&a[1]=x&a[0]=z', { arrayLimit: 2, throwOnLimitExceeded: true }); },
                new RangeError('Array limit exceeded. Only 2 elements allowed in an array.'),
                'three values merged after a scalar still exceed arrayLimit'
            );

            sst.deepEqual(
                qs.parse('a[1]=x&a[]=y&a[]=z', { arrayLimit: 2 }),
                { a: { 0: 'y', 1: 'x', 2: 'z' } },
                'more elements than arrayLimit still converts when the array has holes'
            );
            sst['throws'](
                function () { qs.parse('a[1]=x&a[]=y&a[]=z', { arrayLimit: 2, throwOnLimitExceeded: true }); },
                new RangeError('Array limit exceeded. Only 2 elements allowed in an array.'),
                'and throws with throwOnLimitExceeded'
            );

            sst.end();
        });

        st.test('counts sparse elements when an indexed array follows a scalar', function (sst) {
            sst.deepEqual(qs.parse('a=y&a[19]=x'), { a: ['y', 'x'] }, 'within the default limit');
            sst.deepEqual(
                qs.parse('a=y&a[19]=x', { throwOnLimitExceeded: true }),
                { a: ['y', 'x'] },
                'the default limit does not reject two values'
            );
            sst.deepEqual(qs.parse('a=y&a[1]=x', { arrayLimit: 2 }), { a: ['y', 'x'] }, 'at a custom limit');
            sst.deepEqual(
                qs.parse({ a: 'y', 'a[1]': 'x' }, { arrayLimit: 2, throwOnLimitExceeded: true }),
                { a: ['y', 'x'] },
                'object input also counts elements'
            );
            var sparse = ['y'];
            sparse[2] = 'x';
            sst.deepEqual(
                qs.parse('a=y&a[1]=x', { arrayLimit: 2, allowSparse: true, throwOnLimitExceeded: true }),
                { a: sparse },
                'allowSparse keeps the hole without counting it'
            );

            sst.end();
        });

        st.test('does not visit the holes of a sparse indexed array', { skip: !hasPropertyDescriptors }, function (sst) {
            var holeReads = 0;
            sst.teardown(mockProperty(Array.prototype, 5, {
                get: function () {
                    holeReads += 1;
                    return void undefined;
                },
                set: function () {},
                nonEnumerable: true
            }));

            sst.deepEqual(qs.parse('a[0]=x&a[10]=y'), { a: ['x', 'y'] }, 'merging into a sparse array');
            sst.deepEqual(qs.parse('a[10]=y'), { a: ['y'] }, 'compacting a sparse array');
            sst.deepEqual(qs.parse('a[10]=y&a[b]=z'), { a: { 10: 'y', b: 'z' } }, 'converting a sparse array to an object');
            sst.deepEqual(qs.parse('a[19]=x&a[19][b]=y&a[0]=z'), { a: ['z', 'x', { b: 'y' }] }, 'counting a sparse array longer than arrayLimit');
            sst.equal(holeReads, 0, 'no hole was read');

            sst.end();
        });

        st.test('counts every element added to a sparse array longer than arrayLimit', function (sst) {
            var appends = 'a[4]=w&a[0]x1=p&a[0]x2=q&a[0]x3=r&a[0]x4=s';
            sst.deepEqual(
                qs.parse(appends, { arrayLimit: 5 }),
                { a: ['p', 'w', 'q', 'r', 's'] },
                'five elements stay an array'
            );
            sst.deepEqual(
                qs.parse(appends + '&a[0]x5=t', { arrayLimit: 5 }),
                { a: { 0: 'p', 4: 'w', 5: 'q', 6: 'r', 7: 's', 8: 't' } },
                'a sixth element converts to an object'
            );
            sst['throws'](
                function () { qs.parse(appends + '&a[0]x5=t', { arrayLimit: 5, throwOnLimitExceeded: true }); },
                new RangeError('Array limit exceeded. Only 5 elements allowed in an array.'),
                'and throws with throwOnLimitExceeded'
            );

            var holesFilled = 'a[4]=w&a=p&a[0]x1=q&a[1]x2=r&a[2]x3=s';
            sst.deepEqual(
                qs.parse(holesFilled, { arrayLimit: 5 }),
                { a: ['q', 'r', 's', 'w', 'p'] },
                'a value written into a hole is an element too'
            );
            sst['throws'](
                function () { qs.parse(holesFilled + '&a[3]x4=t', { arrayLimit: 5, throwOnLimitExceeded: true }); },
                new RangeError('Array limit exceeded. Only 5 elements allowed in an array.'),
                'so a sixth hole filled throws'
            );

            var named = ['q'];
            named.foo = 'F';
            named['-1'] = 'F';
            named['01'] = 'F';
            named['1x'] = 'F';
            named['4294967295'] = 'F';
            sst.deepEqual(
                qs.parse({ 'a[4]': 'w', a: 'p', '[a]': named, 'a[1]x': 'r', 'a[2]x': 's' }, { arrayLimit: 5, throwOnLimitExceeded: true }),
                { a: ['q', 'r', 's', 'w', 'p'] },
                'a non-index property of an input array is not an element'
            );

            sst.end();
        });

        st.test('counts an array again in each parse, after the caller changes it', function (sst) {
            var Holder = function Holder() {
                this.q = [];
                this.q[3] = 'x';
            };

            var grown = new Holder();
            qs.parse({ a: grown, 'a[q]': 'y' }, { arrayLimit: 3 });
            grown.q[grown.q.length] = 'p';
            grown.q[grown.q.length] = 'r';
            sst.deepEqual(
                qs.parse({ a: grown, 'a[q]': 'z' }, { arrayLimit: 3 }).a.q,
                { 3: 'x', 4: 'y', 5: 'p', 6: 'r', 7: 'z' },
                'elements the caller added count toward arrayLimit'
            );

            var shrunk = new Holder();
            shrunk.q[2] = 'w';
            qs.parse({ a: shrunk, 'a[q]': 'y' }, { arrayLimit: 3 });
            delete shrunk.q[2];
            delete shrunk.q[3];
            var afterDelete = qs.parse({ a: shrunk, 'a[q]': 'z' }, { arrayLimit: 3, throwOnLimitExceeded: true }).a.q;
            sst.ok(Array.isArray(afterDelete), 'elements the caller removed do not count toward arrayLimit');
            sst.deepEqual(Object.keys(afterDelete), ['4', '5'], 'and the values are appended');

            sst.end();
        });

        st.test('enforces arrayLimit when a strictMerge conflict appends to its container', function (sst) {
            var aliased = 'a[z]=o&a=p&a[y]=q&[a]=r';
            sst['throws'](
                function () { qs.parse(aliased, { arrayLimit: 2, throwOnLimitExceeded: true }); },
                new RangeError('Array limit exceeded. Only 2 elements allowed in an array.'),
                'a third conflicting value throws once the container would exceed arrayLimit'
            );
            sst.deepEqual(
                qs.parse(aliased, { arrayLimit: 3, throwOnLimitExceeded: true }),
                { a: { 0: { z: 'o' }, 1: 'p', 2: 'r', y: 'q' } },
                'appends while the container stays within arrayLimit'
            );
            sst.deepEqual(
                qs.parse(aliased, { arrayLimit: 2 }),
                { a: { 0: { z: 'o' }, 1: 'p', 2: 'r', y: 'q' } },
                'appends without throwing when throwOnLimitExceeded is not set'
            );

            sst.end();
        });

        st.test('enforces arrayLimit when differently spelled keys collide', function (sst) {
            sst['throws'](
                function () { qs.parse('[a]=x&a=y', { arrayLimit: 1, throwOnLimitExceeded: true }); },
                new RangeError('Array limit exceeded. Only 1 element allowed in an array.'),
                'two primitives throw, as `a=x&a=y` does'
            );
            sst['throws'](
                function () { qs.parse('a[b]=x&a=y', { arrayLimit: 1, throwOnLimitExceeded: true }); },
                new RangeError('Array limit exceeded. Only 1 element allowed in an array.'),
                'an object and a primitive throw under strictMerge'
            );
            sst.deepEqual(
                qs.parse('[a]=x&a=y', { arrayLimit: 1 }),
                { a: { 0: 'x', 1: 'y' } },
                'without throwOnLimitExceeded, two primitives convert to an object, as `a=x&a=y` does'
            );
            sst.deepEqual(
                qs.parse('a[b]=x&a=y', { arrayLimit: 1 }),
                { a: { 0: { b: 'x' }, 1: 'y' } },
                'and so do an object and a primitive'
            );
            sst.deepEqual(
                qs.parse('a[b]=x&a=y', { arrayLimit: 2, throwOnLimitExceeded: true }),
                { a: [{ b: 'x' }, 'y'] },
                'a collision within arrayLimit is still an array'
            );

            sst.end();
        });

        st.test('does not throw when cumulative comma combine stays within arrayLimit', function (sst) {
            var result = qs.parse('a=1,2,3&a=4', { comma: true, arrayLimit: 5, throwOnLimitExceeded: true });
            sst.deepEqual(result, { a: ['1', '2', '3', '4'] }, 'combined array within limit is preserved');
            sst.end();
        });

        st.test('throws when a comma array at arrayLimit is combined with one more value', function (sst) {
            var error = new RangeError('Array limit exceeded. Only 2 elements allowed in an array.');
            sst['throws'](
                function () { qs.parse('a=x,y&a=z', { comma: true, arrayLimit: 2, throwOnLimitExceeded: true }); },
                error,
                'a plain value appended to a full comma array'
            );
            sst['throws'](
                function () { qs.parse('a=x&a=y,z', { comma: true, arrayLimit: 2, throwOnLimitExceeded: true }); },
                error,
                'a comma value appended to a plain value'
            );
            sst.end();
        });

        st.test('does not throw when a duplicate of a full comma array is discarded or replaces it', function (sst) {
            sst.deepEqual(
                qs.parse('a=x,y&a=z', { comma: true, arrayLimit: 2, throwOnLimitExceeded: true, duplicates: 'first' }),
                { a: ['x', 'y'] },
                'duplicates: first keeps the full array'
            );
            sst.deepEqual(
                qs.parse('a=x,y&a=z', { comma: true, arrayLimit: 2, throwOnLimitExceeded: true, duplicates: 'last' }),
                { a: 'z' },
                'duplicates: last replaces the full array'
            );
            sst.end();
        });

        st.test('silently combines to an overflow object when throwOnLimitExceeded is not set', function (sst) {
            var result = qs.parse('a=1,2,3&a=4,5,6', { comma: true, arrayLimit: 5 });
            sst.deepEqual(result, { a: { 0: '1', 1: '2', 2: '3', 3: '4', 4: '5', 5: '6' } }, 'converts to object without throwing');
            sst.end();
        });

        st.test('spreads a comma group appended to an already-overflowed object', function (sst) {
            var result = qs.parse('a=1,2,3,4,5,6&a=7,8', { comma: true, arrayLimit: 5 });
            sst.deepEqual(
                result,
                { a: { 0: '1', 1: '2', 2: '3', 3: '4', 4: '5', 5: '6', 6: '7', 7: '8' } },
                'appended comma values are flattened, not nested'
            );
            sst.end();
        });

        st.test('keeps a `[]=` comma group as one element when appended to an already-overflowed key', function (sst) {
            var result = qs.parse('a[]=1&a[]=2&a[]=3&a[]=4,5', { comma: true, arrayLimit: 2 });
            sst.deepEqual(
                result,
                { a: { 0: '1', 1: '2', 2: '3', 3: ['4', '5'] } },
                'nested comma group stays a single element, not double-nested'
            );
            sst.end();
        });

        st.test('spreads every later comma group appended to an already-overflowed object', function (sst) {
            var result = qs.parse('a=1,2,3,4,5,6&a=7,8&a=9,10', { comma: true, arrayLimit: 5 });
            sst.deepEqual(
                result,
                { a: { 0: '1', 1: '2', 2: '3', 3: '4', 4: '5', 5: '6', 6: '7', 7: '8', 8: '9', 9: '10' } },
                'each appended group is flattened in order'
            );
            sst.end();
        });

        st.test('spreads a comma group appended to an object overflowed under the default arrayLimit', function (sst) {
            var values = [];
            for (var i = 0; i <= 20; i += 1) {
                values[values.length] = String(i);
            }
            var expected = {};
            for (var j = 0; j < values.length; j += 1) {
                expected[j] = values[j];
            }
            expected[21] = 'x';
            expected[22] = 'y';

            var result = qs.parse('a=' + values.join(',') + '&a=x,y', { comma: true });
            sst.deepEqual(result, { a: expected }, 'appended values land at indices 21 and 22');
            sst.end();
        });

        st.test('spreads a comma group appended to an already-overflowed object with plainObjects', function (sst) {
            var result = qs.parse('a=1,2,3,4,5,6&a=7,8', { comma: true, arrayLimit: 5, plainObjects: true });
            sst.deepEqual(
                result,
                { __proto__: null, a: { __proto__: null, 0: '1', 1: '2', 2: '3', 3: '4', 4: '5', 5: '6', 6: '7', 7: '8' } },
                'appended comma values are flattened into the null object'
            );
            sst.end();
        });

        st.test('still throws with throwOnLimitExceeded when a comma group is appended to an already-overflowed object', function (sst) {
            sst['throws'](
                function () {
                    qs.parse('a=1,2,3,4,5,6&a=7,8', { comma: true, arrayLimit: 5, throwOnLimitExceeded: true });
                },
                /Array limit exceeded/,
                'throws before spreading the appended group'
            );
            sst.end();
        });

        st.test('orders and limits where a comma group already flattens', function (sst) {
            sst.deepEqual(qs.parse('a=y,z&a=x', { comma: true, arrayLimit: 1 }), { a: { 0: 'y', 1: 'z', 2: 'x' } }, 'an oversized group before a plain value');
            sst.deepEqual(qs.parse('a=x&a=y,z', { comma: true, arrayLimit: 2 }), { a: { 0: 'x', 1: 'y', 2: 'z' } }, 'a group within the limit that overflows only when combined');
            sst.deepEqual(qs.parse('a=x&a=y,z,w', { comma: true }), { a: ['x', 'y', 'z', 'w'] }, 'under the default limit');
            sst.deepEqual(qs.parse('a[]=x&a[]=y,z', { comma: true, arrayLimit: 5 }), { a: ['x', ['y', 'z']] }, 'a `[]=` group within the limit is one element');
            sst.deepEqual(qs.parse('a[]=,', { comma: true, arrayLimit: 0 }), { a: { 0: ['', ''] } }, 'a lone `[]=` group at arrayLimit 0');
            sst['throws'](
                function () { qs.parse('a=x&a=y,z,w', { comma: true, arrayLimit: 2, throwOnLimitExceeded: true }); },
                new RangeError('Array limit exceeded. Only 2 elements allowed in an array.'),
                'an oversized group after a plain value throws with throwOnLimitExceeded'
            );
            sst.end();
        });

        st.test('spreads an oversized comma group appended after a value within the limit', function (sst) {
            sst.deepEqual(qs.parse('a=x&a=y,z,w', { comma: true, arrayLimit: 2 }), { a: { 0: 'x', 1: 'y', 2: 'z', 3: 'w' } }, 'a later group past the limit is flattened like an earlier one');
            sst.deepEqual(qs.parse('a=x&a=y,z', { comma: true, arrayLimit: 1 }), { a: { 0: 'x', 1: 'y', 2: 'z' } }, 'the plain value and the group both overflow');
            sst.deepEqual(
                qs.parse('a=x&a=y&a=1,2,3,4', { comma: true, arrayLimit: 3 }),
                { a: { 0: 'x', 1: 'y', 2: '1', 3: '2', 4: '3', 5: '4' } },
                'appended after an array of combined duplicates'
            );
            sst.deepEqual(
                qs.parse('a=x&a=y,z,w&a=v', { comma: true, arrayLimit: 2 }),
                { a: { 0: 'x', 1: 'y', 2: 'z', 3: 'w', 4: 'v' } },
                'a later plain value continues after the spread group'
            );
            sst.deepEqual(
                qs.parse('a=x&a=y,z,w', { comma: true, arrayLimit: 2, plainObjects: true }),
                { __proto__: null, a: { __proto__: null, 0: 'x', 1: 'y', 2: 'z', 3: 'w' } },
                'with plainObjects'
            );
            sst.end();
        });

        st.test('spreads an oversized comma group appended to an oversized comma group', function (sst) {
            sst.deepEqual(
                qs.parse('a=1,2,3&a=4,5,6', { comma: true, arrayLimit: 2 }),
                { a: { 0: '1', 1: '2', 2: '3', 3: '4', 4: '5', 5: '6' } },
                'both groups past the limit are flattened in order'
            );
            sst.end();
        });

        st.test('keeps a later `[]=` comma group as one element when it is past arrayLimit 0', function (sst) {
            sst.deepEqual(qs.parse('a[]=&a[]=,', { comma: true, arrayLimit: 0 }), { a: { 0: '', 1: ['', ''] } }, 'element 1 is the group itself, not wrapped one level deeper');
            sst.deepEqual(qs.parse('a[]=x&a[]=y,z', { comma: true, arrayLimit: 0 }), { a: { 0: 'x', 1: ['y', 'z'] } }, 'with non-empty values');
            sst.end();
        });
        st.test('does not throw for comma groups nested under bracket notation, counting each group as one element', function (sst) {
            var result = qs.parse('a[]=1,2,3&a[]=4,5,6', { comma: true, arrayLimit: 5, throwOnLimitExceeded: true });
            sst.deepEqual(result, { a: [['1', '2', '3'], ['4', '5', '6']] }, 'nested comma groups count as one element each');
            sst.end();
        });

        st.test('throws before splitting when a single comma value exceeds arrayLimit', function (sst) {
            sst['throws'](
                function () {
                    qs.parse('a=1,2,3,4,5,6', { comma: true, arrayLimit: 5, throwOnLimitExceeded: true });
                },
                new RangeError('Array limit exceeded. Only 5 elements allowed in an array.'),
                'a flat comma value over the limit throws'
            );

            sst['throws'](
                function () {
                    qs.parse('a=1,2', { comma: true, arrayLimit: 1, throwOnLimitExceeded: true });
                },
                new RangeError('Array limit exceeded. Only 1 element allowed in an array.'),
                'singular message at arrayLimit 1'
            );

            sst['throws'](
                function () {
                    qs.parse('a[b]=1,2,3,4,5,6', { comma: true, arrayLimit: 5, throwOnLimitExceeded: true });
                },
                new RangeError('Array limit exceeded. Only 5 elements allowed in an array.'),
                'a non-bracket nested key comma value over the limit throws'
            );
            sst.end();
        });

        st.test('does not throw for a single comma value within arrayLimit', function (sst) {
            sst.deepEqual(
                qs.parse('a=1,2,3', { comma: true, arrayLimit: 5, throwOnLimitExceeded: true }),
                { a: ['1', '2', '3'] },
                'within the limit'
            );
            sst.deepEqual(
                qs.parse('a=1,2,3,4,5', { comma: true, arrayLimit: 5, throwOnLimitExceeded: true }),
                { a: ['1', '2', '3', '4', '5'] },
                'exactly at the limit'
            );
            sst.end();
        });

        st.test('throws before splitting when a bracketed comma group exceeds arrayLimit', function (sst) {
            sst['throws'](
                function () {
                    qs.parse('a[]=1,2,3,4,5,6', { comma: true, arrayLimit: 5, throwOnLimitExceeded: true });
                },
                new RangeError('Array limit exceeded. Only 5 elements allowed in an array.'),
                'the inner group is itself an array and is subject to arrayLimit'
            );
            sst.end();
        });

        st.test('throws before splitting when a comma group under `[]=` exceeds arrayLimit', function (sst) {
            sst['throws'](
                function () {
                    qs.parse('a[]=1,2,3,4', { comma: true, arrayLimit: 3, throwOnLimitExceeded: true });
                },
                new RangeError('Array limit exceeded. Only 3 elements allowed in an array.'),
                'a bracket-push comma group over the limit throws like the flat form'
            );

            sst['throws'](
                function () {
                    qs.parse('a[]=1,2', { comma: true, arrayLimit: 1, throwOnLimitExceeded: true });
                },
                new RangeError('Array limit exceeded. Only 1 element allowed in an array.'),
                'singular message at arrayLimit 1'
            );

            sst['throws'](
                function () {
                    qs.parse('a[b][]=1,2,3,4', { comma: true, arrayLimit: 3, throwOnLimitExceeded: true });
                },
                new RangeError('Array limit exceeded. Only 3 elements allowed in an array.'),
                'a nested bracket-push key throws'
            );

            sst['throws'](
                function () {
                    qs.parse('a[][]=1,2,3,4', { comma: true, arrayLimit: 3, throwOnLimitExceeded: true });
                },
                new RangeError('Array limit exceeded. Only 3 elements allowed in an array.'),
                'a doubly bracket-pushed key throws'
            );

            sst['throws'](
                function () {
                    qs.parse('a[]=5&a[]=1,2,3,4', { comma: true, arrayLimit: 3, throwOnLimitExceeded: true });
                },
                new RangeError('Array limit exceeded. Only 3 elements allowed in an array.'),
                'an oversized group appended after a scalar throws'
            );

            sst['throws'](
                function () {
                    qs.parse('a[]=1,2,3,4&a[]=5', { comma: true, arrayLimit: 3, throwOnLimitExceeded: true });
                },
                new RangeError('Array limit exceeded. Only 3 elements allowed in an array.'),
                'an oversized group throws even when a later part would fit'
            );

            sst['throws'](
                function () {
                    qs.parse('a[]=1,2,3,4&a[]=5', { comma: true, arrayLimit: 3, throwOnLimitExceeded: true, duplicates: 'first' });
                },
                new RangeError('Array limit exceeded. Only 3 elements allowed in an array.'),
                'throws with duplicates: first'
            );

            sst['throws'](
                function () {
                    qs.parse('a[]=5&a[]=1,2,3,4', { comma: true, arrayLimit: 3, throwOnLimitExceeded: true, duplicates: 'last' });
                },
                new RangeError('Array limit exceeded. Only 3 elements allowed in an array.'),
                'throws with duplicates: last'
            );

            sst['throws'](
                function () {
                    qs.parse({ a: '1,2,3,4' }, { comma: true, arrayLimit: 3, throwOnLimitExceeded: true });
                },
                new RangeError('Array limit exceeded. Only 3 elements allowed in an array.'),
                'an oversized comma value in object input throws'
            );

            var big = 'a[]=' + new Array(1e5 + 1).join('1,') + '1';
            sst['throws'](
                function () {
                    qs.parse(big, { comma: true, arrayLimit: 3, throwOnLimitExceeded: true });
                },
                new RangeError('Array limit exceeded. Only 3 elements allowed in an array.'),
                'a very long bracket-push comma group throws'
            );
            sst.end();
        });

        st.test('does not throw for a comma group under `[]=` within arrayLimit', function (sst) {
            sst.deepEqual(
                qs.parse('a[]=1,2,3', { comma: true, arrayLimit: 3, throwOnLimitExceeded: true }),
                { a: [['1', '2', '3']] },
                'an inner group exactly at the limit stays a single nested element'
            );
            sst.deepEqual(
                qs.parse('a[]=1,2,3&a[]=4,5,6&a[]=7', { comma: true, arrayLimit: 3, throwOnLimitExceeded: true }),
                { a: [['1', '2', '3'], ['4', '5', '6'], '7'] },
                'each group counts as one element of the outer array'
            );
            sst.deepEqual(
                qs.parse('a[b][]=1,2,3', { comma: true, arrayLimit: 3, throwOnLimitExceeded: true }),
                { a: { b: [['1', '2', '3']] } },
                'nested bracket-push key within the limit'
            );
            sst.deepEqual(
                qs.parse({ a: '1,2,3' }, { comma: true, arrayLimit: 3, throwOnLimitExceeded: true }),
                { a: ['1', '2', '3'] },
                'object input within the limit'
            );
            sst.end();
        });

        st.test('keeps an oversized comma group under `[]=` as a nested array without throwOnLimitExceeded', function (sst) {
            sst.deepEqual(
                qs.parse('a[]=1,2,3,4', { comma: true, arrayLimit: 3 }),
                { a: [['1', '2', '3', '4']] },
                'the inner group is not converted to an overflow object'
            );
            sst.end();
        });

        st.test('throws for a bracketed comma group when arrayLimit is 0', function (sst) {
            sst['throws'](
                function () {
                    qs.parse('a[]=1,2,3', { comma: true, arrayLimit: 0, throwOnLimitExceeded: true });
                },
                new RangeError('Array limit exceeded. Only 0 elements allowed in an array.'),
                'a single bracketed element still exceeds arrayLimit 0'
            );
            sst.end();
        });

        st.end();
    });

    t.test('converts an oversized indexed comma group but keeps a `[]=` group nested', function (st) {
        st.deepEqual(qs.parse('a[]=1,2,3,4', { comma: true, arrayLimit: 3 }), { a: [['1', '2', '3', '4']] }, 'a `[]=` group stays a nested array');
        st.deepEqual(qs.parse('a[0]=1,2,3,4', { comma: true, arrayLimit: 3 }), { a: [{ 0: '1', 1: '2', 2: '3', 3: '4' }] }, 'an indexed group becomes an object');
        st.end();
    });

    t.test('throws on an oversized comma part even when duplicates discards or replaces it', function (st) {
        var error = new RangeError('Array limit exceeded. Only 2 elements allowed in an array.');
        st['throws'](
            function () { qs.parse('a=1,2,3&a=y', { comma: true, arrayLimit: 2, throwOnLimitExceeded: true, duplicates: 'last' }); },
            error,
            'last: a part that is later replaced'
        );
        st['throws'](
            function () { qs.parse('a=x&a=1,2,3', { comma: true, arrayLimit: 2, throwOnLimitExceeded: true, duplicates: 'first' }); },
            error,
            'first: a part that is discarded'
        );
        st.end();
    });

    t.test('only a canonical non-negative integer is an array index', function (st) {
        st.deepEqual(qs.parse('a[01]=x'), { a: { '01': 'x' } }, 'a leading zero makes an object key');
        st.deepEqual(qs.parse('a[%2B1]=x'), { a: { '+1': 'x' } }, 'a sign makes an object key');
        st.deepEqual(qs.parse('a[1e1]=x'), { a: { '1e1': 'x' } }, 'exponent notation makes an object key');
        st.deepEqual(qs.parse('a[1.0]=x'), { a: { '1.0': 'x' } }, 'a decimal point makes an object key');
        st.deepEqual(qs.parse('a[1]=x'), { a: ['x'] }, 'a canonical index makes an array');
        st.end();
    });

    t.test('a repeated explicit index is a duplicate key', function (st) {
        st.deepEqual(qs.parse('a[0]=b&a[0]=c'), { a: [['b', 'c']] }, 'combine: the values combine at that index');
        st.deepEqual(qs.parse('a[0]=b&a[0]=c', { duplicates: 'first' }), { a: ['b'] }, 'first');
        st.deepEqual(qs.parse('a[0]=b&a[0]=c', { duplicates: 'last' }), { a: ['c'] }, 'last');
        st.end();
    });

    t.test('strictMerge wraps only the first conflict; later pieces merge into the array', function (st) {
        st.deepEqual(qs.parse('a[z]=o&a=p'), { a: [{ z: 'o' }, 'p'] }, 'two conflicting pieces wrap');
        st.deepEqual(qs.parse('a[z]=o&a=p&a[y]=q'), { a: { 0: { z: 'o' }, 1: 'p', y: 'q' } }, 'a later named key converts the array to an object');
        st.deepEqual(qs.parse('a[20]=x&a=y'), { a: { 20: 'x', 21: 'y' } }, 'a plain value appends to an overflow object as it does to an array');
        st.end();
    });

    t.test('appending objects with `[]` merges them into one element; indices give separate objects', function (st) {
        st.deepEqual(qs.parse('a[][b]=c&a[][d]=e'), { a: [{ b: 'c', d: 'e' }] });
        st.deepEqual(qs.parse('a[][b]=c&a[][b]=e'), { a: [{ b: ['c', 'e'] }] });
        st.deepEqual(qs.parse('a[0][b]=c&a[1][d]=e'), { a: [{ b: 'c' }, { d: 'e' }] });
        st.end();
    });

    t.test('object input: a falsy primitive merged into an array is kept', function (st) {
        st.deepEqual(qs.parse({ 'a[0]': 'x', a: 0 }), { a: ['x', 0] });
        st.deepEqual(qs.parse({ 'a[0]': 'x', a: false }), { a: ['x', false] });
        st.deepEqual(qs.parse({ 'a[0]': 'x', a: '' }), { a: ['x', ''] });
        st.deepEqual(qs.parse({ 'a[0]': 'x', a: 1 }), { a: ['x', 1] });
        st.end();
    });

    t.test('a trailing `[]` keeps its append meaning when `depth` keeps the key literal', function (st) {
        st.deepEqual(qs.parse('a[]=1&a[]=2', { depth: 0, duplicates: 'last' }), { 'a[]': ['1', '2'] });
        st.deepEqual(qs.parse('a[]=1&a[]=2', { depth: 0, duplicates: 'first' }), { 'a[]': ['1', '2'] });
        st.deepEqual(qs.parse('a[b][]=1&a[b][]=2', { depth: 1, duplicates: 'last' }), { a: { b: { '[]': ['1', '2'] } } });
        st.deepEqual(qs.parse('r[]=a,b&r[]=c', { depth: 0, comma: true }), { 'r[]': [['a', 'b'], 'c'] });
        st.deepEqual(qs.parse('a[0]=b,c', { depth: 0, comma: true }), { 'a[0]': ['b', 'c'] }, 'a literal index does not group');
        st.end();
    });

    t.test('a dropped prototype parameter adds nothing to the result', function (st) {
        st.deepEqual(qs.parse('toString=&toString=', { arrayLimit: -1 }), {});
        st.deepEqual(qs.parse('toString[0]=1', { arrayLimit: 0, throwOnLimitExceeded: true }), {});
        st.deepEqual(qs.parse('toString[n][toString]=', { depth: 1, strictDepth: true }), {});
        st.end();
    });

    t.test('a nested `__proto__` segment is skipped, not assigned', function (st) {
        st.test('by default, the parameter is dropped', { skip: !{}.hasOwnProperty.call(Object.prototype, '__proto__') }, function (sst) {
            sst.deepEqual(qs.parse('a[b][__proto__]=x'), {});
            sst.end();
        });

        var allowed = qs.parse('a[b][__proto__]=x', { allowPrototypes: true });
        st.deepEqual(allowed, { a: { b: {} } }, 'allowPrototypes: the parents are created');
        st.equal(Object.getPrototypeOf(allowed.a.b), Object.prototype, 'allowPrototypes: the prototype is untouched');

        st.test('plainObjects: the parents are created', { skip: !hasProto }, function (sst) {
            sst.deepEqual(
                qs.parse('a[b][__proto__]=x', { plainObjects: true }),
                { __proto__: null, a: { __proto__: null, b: { __proto__: null } } }
            );
            sst.end();
        });

        st.end();
    });

    t.test('allowDots: a dot that is not followed by a name stays in the key', function (st) {
        st.deepEqual(qs.parse('a.=x', { allowDots: true }), { 'a.': 'x' }, 'a trailing dot');
        st.deepEqual(qs.parse('a..b=x', { allowDots: true }), { 'a.': { b: 'x' } }, 'a double dot: the first dot is literal');
        st.deepEqual(qs.parse('a.[b]=x', { allowDots: true }), { 'a.': { b: 'x' } }, 'a dot before a bracket is literal');
        st.end();
    });

    t.test('duplicates compares keys as spelled, not the paths they reach', function (st) {
        st.deepEqual(qs.parse('r.r=x&r[r]=y', { allowDots: true, duplicates: 'last' }), { r: { r: ['x', 'y'] } }, 'last: dot and bracket spellings merge');
        st.deepEqual(qs.parse('r.r=x&r[r]=y', { allowDots: true, duplicates: 'first' }), { r: { r: ['x', 'y'] } }, 'first: dot and bracket spellings merge');
        st.deepEqual(qs.parse('r[r]=x&r[r]=y', { allowDots: true, duplicates: 'last' }), { r: { r: 'y' } }, 'last: one spelling');
        st.deepEqual(qs.parse('[a]=x&a=y', { duplicates: 'last' }), { a: ['x', 'y'] }, 'last: bracketed and plain spellings merge');
        st.end();
    });

    t.test('a value with a malformed escape is left wholly undecoded', function (st) {
        st.deepEqual(qs.parse('a=%20%'), { a: '%20%' }, 'a valid escape next to a lone % is not decoded');
        st.deepEqual(qs.parse('a=%20%zz'), { a: '%20%zz' }, 'a valid escape next to an invalid one is not decoded');
        st.deepEqual(qs.parse('a=%20%', { charset: 'iso-8859-1' }), { a: ' %' }, 'iso-8859-1 decodes each valid escape');
        st.end();
    });

    t.end();
});

test('parses empty keys', function (t) {
    emptyTestCases.forEach(function (testCase) {
        t.test('skips empty string key with ' + testCase.input, function (st) {
            st.deepEqual(qs.parse(testCase.input), testCase.noEmptyKeys);

            st.end();
        });

        t.test('parses an object with empty string key with ' + testCase.input, function (st) {
            st.deepEqual(qs.parse(testCase.input, { allowEmptyKeys: true }), testCase.withEmptyKeys, 'input');
            st.deepEqual(qs.parse(testCase.stringifyOutput.indices, { allowEmptyKeys: true }), testCase.withEmptyKeys, 'indices stringify output');
            st.deepEqual(qs.parse(testCase.stringifyOutput.brackets, { allowEmptyKeys: true }), testCase.withEmptyKeys, 'brackets stringify output');

            st.end();
        });

        t.test('skips empty string key with ' + testCase.input + ' and `allowEmptyKeys: false`', function (st) {
            st.deepEqual(qs.parse(testCase.input, { allowEmptyKeys: false }), testCase.noEmptyKeys);

            st.end();
        });
    });

    t.test('nested arrays under an empty key parse like they do under a non-empty key', function (st) {
        st.deepEqual(qs.parse('[][0]=2&[][1]=3', { allowEmptyKeys: true }), { '': ['2', '3'] });
        st.deepEqual(qs.parse('[][0]=2&[][1]=3&[a]=2', { allowEmptyKeys: true }), { '': { 0: '2', 1: '3', a: '2' } });

        st.end();
    });

    t.test('an empty key with `parseArrays: false` is not an array index', function (st) {
        st.deepEqual(qs.parse('=1', { allowEmptyKeys: true, parseArrays: false }), { '': '1' });
        st.deepEqual(qs.parse('[a]=1', { allowEmptyKeys: true, parseArrays: false }), { '': { a: '1' } });
        st.deepEqual(qs.parse('[]=1', { allowEmptyKeys: true, parseArrays: false }), { '': { 0: '1' } });

        st.end();
    });

    t.test('a bare empty part does not affect combining an empty key', function (st) {
        st.deepEqual(qs.parse('=a&&=b', { allowEmptyKeys: true }), { '': ['a', 'b'] });

        st.end();
    });

    t.test('throws if `allowEmptyKeys` is not a boolean', function (st) {
        st['throws'](
            function () { qs.parse('', { allowEmptyKeys: 'yes' }); },
            TypeError
        );

        st.end();
    });
});

test('`duplicates` option', function (t) {
    v.nonStrings.concat('not a valid option').forEach(function (invalidOption) {
        if (typeof invalidOption !== 'undefined') {
            t['throws'](
                function () { qs.parse('', { duplicates: invalidOption }); },
                TypeError,
                'throws on invalid option: ' + inspect(invalidOption)
            );
        }
    });

    t.test('keys with decoded escapes', function (st) {
        st.deepEqual(qs.parse('a%252eb=x&a%252Eb=y', { decodeDotInKeys: true }), { 'a.b': ['x', 'y'] }, 'decodeDotInKeys, combine');
        st.deepEqual(qs.parse('a%252eb=x&a%252eb=y', { decodeDotInKeys: true, duplicates: 'last' }), { 'a.b': 'y' }, 'decodeDotInKeys, last, one spelling');
        st.deepEqual(
            qs.parse('a%252eb=x&a%252Eb=y', { allowDots: true, decodeDotInKeys: false, duplicates: 'last' }),
            { 'a%2eb': 'x', 'a%2Eb': 'y' },
            'escapes that are not decoded keep their spelling'
        );
        st.deepEqual(qs.parse('a%253ab=x', { decodeDotInKeys: true, decodeBracketsInKeys: true }), { 'a%3ab': 'x' }, 'other escapes keep their hex case');
        st.deepEqual(
            qs.parse('x=a', {
                decodeDotInKeys: true,
                decodeBracketsInKeys: true,
                decoder: function (str, defaultDecoder, charset, type) {
                    return type === 'key' ? 1 : defaultDecoder(str, defaultDecoder, charset, type);
                }
            }),
            { 1: 'a' },
            'a decoder may return a non-string key'
        );
        st.end();
    });

    t.test('the hex case of a decoded key escape does not split a key', function (st) {
        st.deepEqual(qs.parse('a%252eb=x&a%252Eb=y', { decodeDotInKeys: true, duplicates: 'last' }), { 'a.b': 'y' }, 'decodeDotInKeys, last');
        st.deepEqual(qs.parse('a%252eb=x&a%252Eb=y', { decodeDotInKeys: true, duplicates: 'first' }), { 'a.b': 'x' }, 'decodeDotInKeys, first');
        st.deepEqual(qs.parse('a%252eb&a%252Eb=y', { decodeDotInKeys: true, duplicates: 'last' }), { 'a.b': 'y' }, 'decodeDotInKeys, last, first key has no `=`');
        st.deepEqual(
            qs.parse('a.b%252ec=x&a.b%252Ec=y', { allowDots: true, decodeDotInKeys: true, duplicates: 'last' }),
            { a: { 'b.c': 'y' } },
            'decodeDotInKeys with allowDots, last'
        );
        st.deepEqual(
            qs.parse('a%255bb%255d=x&a%255Bb%255D=y', { decodeBracketsInKeys: true, duplicates: 'last' }),
            { 'a[b]': 'y' },
            'decodeBracketsInKeys, last'
        );
        st.deepEqual(
            qs.parse('a%255bb%255d=x&a%255Bb%255D=y', { decodeBracketsInKeys: true, duplicates: 'first' }),
            { 'a[b]': 'x' },
            'decodeBracketsInKeys, first'
        );
        st.end();
    });

    t.deepEqual(
        qs.parse('foo=bar&foo=baz'),
        { foo: ['bar', 'baz'] },
        'duplicates: default, combine'
    );

    t.deepEqual(
        qs.parse('foo=bar&foo=baz', { duplicates: 'combine' }),
        { foo: ['bar', 'baz'] },
        'duplicates: combine'
    );

    t.deepEqual(
        qs.parse('foo=bar&foo=baz', { duplicates: 'first' }),
        { foo: 'bar' },
        'duplicates: first'
    );

    t.deepEqual(
        qs.parse('foo=bar&foo=baz', { duplicates: 'last' }),
        { foo: 'baz' },
        'duplicates: last'
    );

    t.test('bracket notation always combines regardless of duplicates', function (st) {
        st.deepEqual(
            qs.parse('a=1&a=2&b[]=1&b[]=2', { duplicates: 'last' }),
            { a: '2', b: ['1', '2'] },
            'duplicates last: unbracketed takes last, bracketed combines'
        );

        st.deepEqual(
            qs.parse('b[]=1&b[]=2', { duplicates: 'last' }),
            { b: ['1', '2'] },
            'duplicates last: bracketed always combines'
        );

        st.deepEqual(
            qs.parse('b[]=1&b[]=2', { duplicates: 'first' }),
            { b: ['1', '2'] },
            'duplicates first: bracketed always combines'
        );

        st.deepEqual(
            qs.parse('a=1&a=2&b[]=1&b[]=2', { duplicates: 'first' }),
            { a: '1', b: ['1', '2'] },
            'duplicates first: unbracketed takes first, bracketed combines'
        );

        st.deepEqual(qs.parse('b[]=1&b[]', { duplicates: 'first' }), { b: ['1', ''] }, 'duplicates first: a bracketed key with no `=` combines');
        st.deepEqual(qs.parse('b[]=1&b[]', { duplicates: 'last' }), { b: ['1', ''] }, 'duplicates last: a bracketed key with no `=` combines');
        st.deepEqual(qs.parse('b[]&b[]=1', { duplicates: 'last' }), { b: ['', '1'] }, 'duplicates last: a bracketed key with no `=` first combines');
        st.deepEqual(
            qs.parse('b[]=1&b[]', { duplicates: 'first', strictNullHandling: true }),
            { b: ['1', null] },
            'duplicates first: a bracketed key with no `=` combines its null with strictNullHandling'
        );
        st.deepEqual(qs.parse('[]=1&[]', { duplicates: 'first' }), { 0: '1', 1: '' }, 'duplicates first: a bare `[]` key with no `=` combines');

        st.end();
    });

    t.test('duplicates does not affect distinct indices or comma-joined values', function (st) {
        st.deepEqual(qs.parse('a[0]=b&a[1]=c', { duplicates: 'first' }), { a: ['b', 'c'] }, 'duplicates first: distinct indices');
        st.deepEqual(qs.parse('a[0]=b&a[1]=c', { duplicates: 'last' }), { a: ['b', 'c'] }, 'duplicates last: distinct indices');
        st.deepEqual(qs.parse('a=b,c', { duplicates: 'first' }), { a: 'b,c' }, 'duplicates first: comma-joined value');
        st.deepEqual(qs.parse('a=b,c', { duplicates: 'last' }), { a: 'b,c' }, 'duplicates last: comma-joined value');
        st.end();
    });

    t.test('folds many duplicates into one array without copying it for each one', function (st) {
        var calls = 0;
        var combine = utils.combine;
        st.teardown(mockProperty(utils, 'combine', {
            value: function () {
                calls += 1;
                return combine.apply(this, arguments);
            }
        }));

        var parts = [];
        var expected = [];
        for (var i = 0; i < 100; i += 1) {
            parts[parts.length] = 'a=' + i;
            expected[expected.length] = String(i);
        }

        st.deepEqual(qs.parse(parts.join('&'), { arrayLimit: 100 }), { a: expected }, 'keeps every value, in order');
        st.equal(calls, 1, 'only the first duplicate goes through `utils.combine`');

        st.end();
    });

    t.test('does not mutate an array returned by the decoder when combining duplicates', function (st) {
        var shared = ['x'];
        var decoder = function (str, defaultDecoder, charset, type) {
            return type === 'value' ? shared : defaultDecoder(str, defaultDecoder, charset);
        };

        st.deepEqual(qs.parse('a=1&a=2&a=3', { decoder: decoder }), { a: ['x', 'x', 'x'] }, 'each duplicate is spread into the result');
        st.deepEqual(shared, ['x'], 'the array the decoder returned is unchanged');

        st.end();
    });

    t.test('plain and `[]` spellings of one key', function (st) {
        st.deepEqual(qs.parse('a[]=x&a[]=z&a=y'), { a: ['x', 'z', 'y'] }, 'a trailing plain value stays last');
        st.deepEqual(qs.parse('a[]=x&a=y', { depth: 0 }), { 'a[]': 'x', a: 'y' }, 'with depth 0 the two spellings stay separate literal keys');
        st.deepEqual(qs.parse('a[]&a=x', { allowEmptyArrays: true }), { a: ['x'] }, 'with allowEmptyArrays a bare [] is an empty array, not an element');
        st.deepEqual(
            qs.parse('a[]&a=y', { allowEmptyArrays: true, strictEmptyHandling: true }),
            { a: ['y'] },
            'with allowEmptyArrays and strictEmptyHandling a bare [] is an empty array, not an element'
        );
        st.deepEqual(qs.parse('a[0]=x&a[0][]=y'), { a: ['x', ['y']] }, 'an index plus [] nests the value');
        st.deepEqual(qs.parse('a[]=x&a[][]=y'), { a: ['x', 'y'] }, 'a key ending in [] plus another []');
        st.deepEqual(qs.parse('a[][b]=x&a[][b][]=y'), { a: [{ b: ['x', 'y'] }] }, 'a [] inside both spellings');
        st.deepEqual(qs.parse('a[]x=v0&a[1]=v1&a[]x[]=v2'), { a: ['v0', 'v1', 'v2'] }, 'text after a [] group');
        st.deepEqual(qs.parse('toString=x&toString[]=y'), {}, 'a prototype key is dropped');
        st.deepEqual(qs.parse('[]=x&=y', { allowEmptyKeys: true }), { '': ['x', 'y'] }, 'an empty key');
        st.deepEqual(qs.parse('a[]=x&a=y&a[b]=z'), { a: { 0: 'x', 1: 'y', b: 'z' } }, 'a named sibling');
        st.deepEqual(qs.parse('a[]=x&a=y&a.b=z', { allowDots: true }), { a: { 0: 'x', 1: 'y', b: 'z' } }, 'a named sibling spelled with a dot');

        st.deepEqual(
            qs.parse('a=x,y&a=z&a[]=w', { comma: true, arrayLimit: 1 }),
            { a: { 0: 'x', 1: 'y', 2: 'z', 3: 'w' } },
            'a comma group past the limit, then a duplicate, then a [] value: each value once'
        );

        var renamingDecoder = function (str, defaultDecoder, charset, type) {
            var value = defaultDecoder(str, defaultDecoder, charset);
            return type === 'key' && value === 'a[]' ? 'b' : value;
        };
        st.deepEqual(qs.parse('a[]=1&b=2&b[]=3', { decoder: renamingDecoder }), { b: ['1', '2', '3'] }, 'a key the decoder renames');

        st.test('with a symbol key from the decoder', { skip: !v.hasSymbols }, function (s2t) {
            var sym = Symbol('s');
            var symbolDecoder = function (str, defaultDecoder, charset, type) {
                var value = defaultDecoder(str, defaultDecoder, charset);
                return type === 'key' && value === 's' ? sym : value;
            };
            s2t.deepEqual(qs.parse('a[]=x&s=y&a=z', { decoder: symbolDecoder }), { a: ['x', 'z'] }, 'the symbol key is dropped');
            s2t.end();
        });

        st.deepEqual(
            qs.parse('__proto__[]=x&__proto__=y', { arrayLimit: 1, throwOnLimitExceeded: true, plainObjects: true }),
            { __proto__: null },
            'a `__proto__` key is dropped without counting its values against the limit'
        );
        st.deepEqual(
            qs.parse('a[__proto__][]=x&a[__proto__]=y', { allowPrototypes: true, arrayLimit: 1, throwOnLimitExceeded: true }),
            { a: {} },
            'a nested `__proto__` key is dropped without counting its values against the limit'
        );
        st['throws'](
            function () { qs.parse('a[]=x&a=y&b[c][d]=1', { depth: 1, strictDepth: true }); },
            RangeError,
            'strictDepth still throws for another key'
        );

        st.end();
    });

    t.test('combining plain and `[]` spellings does not mutate or loop over an array the caller supplied', function (st) {
        var emptyValue = ['E'];
        var result = qs.parse('a&a[]=x&a', { strictEmptyHandling: true, emptyValue: emptyValue });
        st.equal(result.a.length, 3, 'the same `emptyValue` twice gives two elements plus the [] value');
        st.deepEqual(emptyValue, ['E'], 'the `emptyValue` array is unchanged');

        var frozen = Object.freeze(['E']);
        st.doesNotThrow(
            function () { qs.parse('a&a[]=x&a=y', { strictEmptyHandling: true, emptyValue: frozen }); },
            'a frozen `emptyValue` does not throw'
        );

        var shared = ['s'];
        var decoder = function (str, defaultDecoder, charset, type) {
            return type === 'value' && str === 'S' ? shared : defaultDecoder(str, defaultDecoder, charset);
        };
        st.equal(qs.parse('a=S&a[]=x&a=S', { decoder: decoder }).a.length, 3, 'the same decoder array twice gives two elements plus the [] value');
        st.deepEqual(shared, ['s'], 'the array the decoder returned is unchanged');

        st.end();
    });

    t.test('compacts a sparse array the caller supplied without mutating it', function (st) {
        var sparse = function (value) {
            var arr = [];
            arr[1] = value;
            return arr;
        };
        var decoderFor = function (value) {
            return function (str, defaultDecoder, charset, type) {
                return type === 'value' ? value : defaultDecoder(str, defaultDecoder, charset);
            };
        };

        var emptyValue = sparse('e');
        st.deepEqual(qs.parse('a', { strictEmptyHandling: true, emptyValue: emptyValue }), { a: ['e'] }, 'a sparse `emptyValue` is compacted');
        st.deepEqual(Object.keys(emptyValue), ['1'], 'the `emptyValue` array is not compacted');
        st.deepEqual(
            qs.parse('a', { strictEmptyHandling: true, emptyValue: Object.freeze(sparse('f')) }),
            { a: ['f'] },
            'a frozen sparse `emptyValue` is compacted'
        );

        var decoded = sparse('d');
        st.deepEqual(qs.parse('a=1', { decoder: decoderFor(decoded) }), { a: ['d'] }, 'a sparse array from the decoder is compacted');
        st.deepEqual(Object.keys(decoded), ['1'], 'the array from the decoder is not compacted');
        st.deepEqual(qs.parse('a=1', { decoder: decoderFor(Object.freeze(sparse('z'))) }), { a: ['z'] }, 'a frozen sparse array from the decoder is compacted');

        st.test('with a read-only `length`', { skip: !hasPropertyDescriptors }, function (s2t) {
            var readOnly = sparse('r');
            Object.defineProperty(readOnly, 'length', { writable: false });
            s2t.deepEqual(qs.parse('a=1', { decoder: decoderFor(readOnly) }), { a: ['r'] }, 'a sparse array with a read-only `length` is compacted');

            s2t.end();
        });

        st.end();
    });

    t.test('an object from the decoder keeps its array\'s elements when another object from the decoder is frozen', function (st) {
        var kept = ['keep'];
        var holder = { list: kept };
        var frozen = Object.freeze({ list: ['y'] });
        var decoder = function (str, defaultDecoder, charset, type) {
            if (type !== 'value') {
                return defaultDecoder(str, defaultDecoder, charset);
            }
            return str === '1' ? holder : frozen;
        };

        try {
            qs.parse('a=1&b=2', { decoder: decoder });
        } catch (e) {
            st.ok(e instanceof TypeError, 'writing to the frozen object can throw');
        }
        st.deepEqual(holder.list, ['keep'], 'the other object still holds every element');

        st.end();
    });

    t.test('`[]=` in a value does not force combining', function (st) {
        st.deepEqual(
            qs.parse('a[b]=1&a[b]=2[]=3', { duplicates: 'last' }),
            { a: { b: '2[]=3' } },
            'duplicates last: `[]=` in the value is not a bracketed key'
        );

        st.deepEqual(
            qs.parse('a[b]=1&a[b]=2[]=3', { duplicates: 'first' }),
            { a: { b: '1' } },
            'duplicates first: `[]=` in the value is not a bracketed key'
        );

        st.deepEqual(
            qs.parse('a[b]=1&a[b]=2[]=3', { duplicates: 'combine' }),
            { a: { b: ['1', '2[]=3'] } },
            'duplicates combine: still combines'
        );

        st.end();
    });

    t.test('mixing plain and bracket notation', function (st) {
        st.deepEqual(qs.parse('a[]=1&a=2', { duplicates: 'combine' }), { a: ['1', '2'] }, 'duplicates combine: `[]` then plain combine');
        st.deepEqual(qs.parse('a=1&a[b]=2', { duplicates: 'combine' }), { a: ['1', { b: '2' }] }, 'duplicates combine: plain then brackets combine');
        st.deepEqual(
            qs.parse('a.b=1&a=2', { allowDots: true, duplicates: 'combine' }),
            { a: [{ b: '1' }, '2'] },
            'duplicates combine: dots then plain combine'
        );

        st.deepEqual(qs.parse('a[b]=1&a=2', { depth: 0, duplicates: 'first' }), { 'a[b]': '1', a: '2' }, 'duplicates first, depth 0: keys are literal and distinct');
        st.deepEqual(qs.parse('a[b]=1&a=2', { depth: 0, duplicates: 'last' }), { 'a[b]': '1', a: '2' }, 'duplicates last, depth 0: keys are literal and distinct');

        st.deepEqual(qs.parse('[]=1&=2', { duplicates: 'first' }), { 0: '1' }, 'duplicates first: an ignored empty key does not affect `[]`');
        st.deepEqual(qs.parse('[]=1&=2', { duplicates: 'last' }), { 0: '1' }, 'duplicates last: an ignored empty key does not affect `[]`');

        st.end();
    });

    t.test('keeps the holes in sparse arrays a decoder returns when combining duplicates', function (st) {
        var decoder = function (str, defaultDecoder, charset, type) {
            if (type === 'value') {
                var sparse = [];
                sparse[1] = str;
                return sparse;
            }
            return defaultDecoder(str, defaultDecoder, charset);
        };

        var result = qs.parse('a=x&a=y&a=z', { allowSparse: true, decoder: decoder });
        st.equal(result.a.length, 6, 'every value is spread into the result');
        st.deepEqual([0 in result.a, 2 in result.a, 4 in result.a], [false, false, false], 'the holes stay holes');
        st.deepEqual([result.a[1], result.a[3], result.a[5]], ['x', 'y', 'z'], 'the values keep their order');

        st.deepEqual(
            qs.parse('a=x&a=y&a=z&a[4]=w', { decoder: decoder }),
            { a: ['x', 'y', ['w'], 'z'] },
            'an index lands where the hole was, before compaction'
        );

        st.end();
    });

    t.test('combines an empty array a decoder returns', function (st) {
        var decoder = function (str, defaultDecoder, charset, type) {
            if (type === 'value' && str === 'empty') {
                return [];
            }
            return defaultDecoder(str, defaultDecoder, charset);
        };

        st.deepEqual(qs.parse('a=empty&a=x', { decoder: decoder }), { a: ['x'] }, 'an empty array spreads to nothing before a duplicate');
        st.deepEqual(qs.parse('a=x&a=empty', { decoder: decoder }), { a: ['x'] }, 'an empty array spreads to nothing after a duplicate');

        st.end();
    });

    t.test('combines an empty, not concat-spreadable array a decoder returns as an element', { skip: !v.hasSymbols || typeof Symbol.isConcatSpreadable !== 'symbol' || [].concat(Object.defineProperty([], Symbol.isConcatSpreadable, { value: false })).length !== 1 }, function (st) {
        var unspreadable = [];
        unspreadable[Symbol.isConcatSpreadable] = false;
        var decoder = function (str, defaultDecoder, charset, type) {
            if (type === 'value' && str === 'unspreadable') {
                return unspreadable;
            }
            return defaultDecoder(str, defaultDecoder, charset);
        };

        st.deepEqual(qs.parse('a=unspreadable&a=x', { decoder: decoder }), { a: [[], 'x'] }, 'is kept as an element, not spread');

        st.end();
    });

    t.end();
});

test('qs strictDepth option - throw cases', function (t) {
    t.test('throws an exception when depth exceeds the limit with strictDepth: true', function (st) {
        st['throws'](
            function () {
                qs.parse('a[b][c][d][e][f][g][h][i]=j', { depth: 1, strictDepth: true });
            },
            RangeError,
            'throws RangeError'
        );
        st.end();
    });

    t.test('throws an exception for multiple nested arrays with strictDepth: true', function (st) {
        st['throws'](
            function () {
                qs.parse('a[0][1][2][3][4]=b', { depth: 3, strictDepth: true });
            },
            RangeError,
            'throws RangeError'
        );
        st.end();
    });

    t.test('throws an exception for nested objects and arrays with strictDepth: true', function (st) {
        st['throws'](
            function () {
                qs.parse('a[b][c][0][d][e]=f', { depth: 3, strictDepth: true });
            },
            RangeError,
            'throws RangeError'
        );
        st.end();
    });

    t.test('throws an exception for different types of values with strictDepth: true', function (st) {
        st['throws'](
            function () {
                qs.parse('a[b][c][d][e]=true&a[b][c][d][f]=42', { depth: 3, strictDepth: true });
            },
            RangeError,
            'throws RangeError'
        );
        st.end();
    });

});

test('qs strictDepth option - non-throw cases', function (t) {
    t.test('when depth is 0 and strictDepth true, do not throw', function (st) {
        st.doesNotThrow(
            function () {
                qs.parse('a[b][c][d][e]=true&a[b][c][d][f]=42', { depth: 0, strictDepth: true });
            },
            RangeError,
            'does not throw RangeError'
        );
        st.end();
    });

    t.test('parses successfully when depth is within the limit with strictDepth: true', function (st) {
        st.doesNotThrow(
            function () {
                var result = qs.parse('a[b]=c', { depth: 1, strictDepth: true });
                st.deepEqual(result, { a: { b: 'c' } }, 'parses correctly');
            }
        );
        st.end();
    });

    t.test('does not throw an exception when depth exceeds the limit with strictDepth: false', function (st) {
        st.doesNotThrow(
            function () {
                var result = qs.parse('a[b][c][d][e][f][g][h][i]=j', { depth: 1 });
                st.deepEqual(result, { a: { b: { '[c][d][e][f][g][h][i]': 'j' } } }, 'parses with depth limit');
            }
        );
        st.end();
    });

    t.test('parses successfully when depth is within the limit with strictDepth: false', function (st) {
        st.doesNotThrow(
            function () {
                var result = qs.parse('a[b]=c', { depth: 1 });
                st.deepEqual(result, { a: { b: 'c' } }, 'parses correctly');
            }
        );
        st.end();
    });

    t.test('does not throw when depth is exactly at the limit with strictDepth: true', function (st) {
        st.doesNotThrow(
            function () {
                var result = qs.parse('a[b][c]=d', { depth: 2, strictDepth: true });
                st.deepEqual(result, { a: { b: { c: 'd' } } }, 'parses correctly');
            }
        );
        st.end();
    });
});

test('DOS', function (t) {
    var arr = [];
    for (var i = 0; i < 105; i++) {
        arr[arr.length] = 'x';
    }
    var attack = 'a[]=' + arr.join('&a[]=');
    var result = qs.parse(attack, { arrayLimit: 100 });

    t.notOk(Array.isArray(result.a), 'arrayLimit is respected: result is an object, not an array');
    t.equal(Object.keys(result.a).length, 105, 'all values are preserved');

    t.end();
});

test('arrayLimit boundary conditions', function (t) {
    // arrayLimit is the max number of elements allowed in an array
    t.test('exactly at the limit stays as array', function (st) {
        // 3 elements = limit of 3
        var result = qs.parse('a[]=1&a[]=2&a[]=3', { arrayLimit: 3 });
        st.ok(Array.isArray(result.a), 'result is an array when count equals limit');
        st.deepEqual(result.a, ['1', '2', '3'], 'all values present');
        st.end();
    });

    t.test('one over the limit converts to object', function (st) {
        // 4 elements exceeds limit of 3
        var result = qs.parse('a[]=1&a[]=2&a[]=3&a[]=4', { arrayLimit: 3 });
        st.notOk(Array.isArray(result.a), 'result is not an array when over limit');
        st.deepEqual(result.a, { 0: '1', 1: '2', 2: '3', 3: '4' }, 'all values preserved as object');
        st.end();
    });

    t.test('arrayLimit 1 with one value', function (st) {
        // 1 element = limit of 1
        var result = qs.parse('a[]=1', { arrayLimit: 1 });
        st.ok(Array.isArray(result.a), 'result is an array when count equals limit');
        st.deepEqual(result.a, ['1'], 'value preserved as array');
        st.end();
    });

    t.test('arrayLimit 1 with two values converts to object', function (st) {
        // 2 elements exceeds limit of 1
        var result = qs.parse('a[]=1&a[]=2', { arrayLimit: 1 });
        st.notOk(Array.isArray(result.a), 'result is not an array');
        st.deepEqual(result.a, { 0: '1', 1: '2' }, 'all values preserved as object');
        st.end();
    });

    t.end();
});

test('comma + arrayLimit', function (t) {
    t.test('comma-separated values within arrayLimit stay as array', function (st) {
        var result = qs.parse('a=1,2,3', { comma: true, arrayLimit: 5 });
        st.ok(Array.isArray(result.a), 'result is an array');
        st.deepEqual(result.a, ['1', '2', '3'], 'all values present');
        st.end();
    });

    t.test('comma-separated values exceeding arrayLimit convert to object', function (st) {
        var result = qs.parse('a=1,2,3,4', { comma: true, arrayLimit: 3 });
        st.notOk(Array.isArray(result.a), 'result is not an array when over limit');
        st.deepEqual(result.a, { 0: '1', 1: '2', 2: '3', 3: '4' }, 'all values preserved as object');
        st.end();
    });

    t.test('comma-separated values exceeding arrayLimit with throwOnLimitExceeded throws', function (st) {
        st['throws'](
            function () {
                qs.parse('a=1,2,3,4', { comma: true, arrayLimit: 3, throwOnLimitExceeded: true });
            },
            new RangeError('Array limit exceeded. Only 3 elements allowed in an array.'),
            'throws error when comma-split exceeds array limit'
        );

        st['throws'](
            function () {
                qs.parse('a=1,2,3', { comma: true, arrayLimit: 1, throwOnLimitExceeded: true });
            },
            new RangeError('Array limit exceeded. Only 1 element allowed in an array.'),
            'throws error with singular "element" when arrayLimit is 1'
        );
        st.end();
    });

    t.test('comma-separated values at exactly arrayLimit stay as array', function (st) {
        var result = qs.parse('a=1,2,3', { comma: true, arrayLimit: 3 });
        st.ok(Array.isArray(result.a), 'result is an array when exactly at limit');
        st.deepEqual(result.a, ['1', '2', '3'], 'all values present');
        st.end();
    });

    t.end();
});

test('mixed array and object notation', function (t) {
    t.test('array brackets with object key - under limit', function (st) {
        st.deepEqual(
            qs.parse('a[]=b&a[c]=d'),
            { a: { 0: 'b', c: 'd' } },
            'mixing [] and [key] converts to object'
        );
        st.end();
    });

    t.test('array index with object key - under limit', function (st) {
        st.deepEqual(
            qs.parse('a[0]=b&a[c]=d'),
            { a: { 0: 'b', c: 'd' } },
            'mixing [0] and [key] produces object'
        );
        st.end();
    });

    t.test('plain value with array brackets - under limit', function (st) {
        st.deepEqual(
            qs.parse('a=b&a[]=c', { arrayLimit: 20 }),
            { a: ['b', 'c'] },
            'plain value combined with [] stays as array under limit'
        );
        st.end();
    });

    t.test('plain values past the limit, then array brackets', function (st) {
        st.deepEqual(
            qs.parse('a=x&a=y&a[]=z', { arrayLimit: 1 }),
            { a: { 0: 'x', 1: 'y', 2: 'z' } },
            'a [] value after plain duplicates that overflowed is appended, not merged into index 0'
        );

        var twentyOne = [];
        var expected = {};
        for (var i = 0; i < 21; i++) {
            twentyOne[twentyOne.length] = 'a=v' + i;
            expected[i] = 'v' + i;
        }
        expected[21] = 'z';
        st.deepEqual(
            qs.parse(twentyOne.join('&') + '&a[]=z'),
            { a: expected },
            'with the default arrayLimit, the 22nd value is appended at index 21'
        );

        st.deepEqual(
            qs.parse('a=x&a=y&a[]=z&a[]=w', { arrayLimit: 1 }),
            { a: { 0: 'x', 1: 'y', 2: 'z', 3: 'w' } },
            'every later [] value is appended in order'
        );
        st.end();
    });

    t.test('plain and [] values for the same key keep input order', function (st) {
        st.deepEqual(
            qs.parse('a[]=x&a=y&a[]=z'),
            { a: ['x', 'y', 'z'] },
            'a plain value between [] values stays in place'
        );
        st.deepEqual(
            qs.parse('a=x&a[]=y&a=z'),
            { a: ['x', 'y', 'z'] },
            'a [] value between plain values stays in place'
        );
        st.deepEqual(
            qs.parse('a[]=x&a=y&a[]=z&a[]=w'),
            { a: ['x', 'y', 'z', 'w'] },
            'several [] values after a plain value stay in order'
        );
        st.deepEqual(
            qs.parse('a[]=x&a=y&a[]=z', { arrayLimit: 1 }),
            { a: { 0: 'x', 1: 'y', 2: 'z' } },
            'past the limit the order is kept in the overflow object'
        );
        st.deepEqual(
            qs.parse('a[b]=x&a[b][]=y&a[b]=z'),
            { a: { b: ['x', 'y', 'z'] } },
            'the same for a nested key'
        );
        st.deepEqual(
            qs.parse('a[x]&a[x][]&a[x]=', { strictEmptyHandling: true }),
            { a: { x: [null, null, ''] } },
            'bare and empty values stay in place'
        );
        st.deepEqual(
            qs.parse('a=v0&a[]=v1,v2&a=v3', { comma: true }),
            { a: ['v0', ['v1', 'v2'], 'v3'] },
            'a comma group under [] stays one element, in place'
        );
        st.deepEqual(
            qs.parse('a=1,2,3&a[]=x&a=y', { comma: true, arrayLimit: 2 }),
            { a: { 0: '1', 1: '2', 2: '3', 3: 'x', 4: 'y' } },
            'a comma group past the limit, then [] and plain values: each value once, in order'
        );
        st.deepEqual(qs.parse('b=x&b[]=y&b=z&=w'), { b: ['x', 'y', 'z'] }, 'an empty key elsewhere does not get in the way');

        var renamingDecoder = function (str, defaultDecoder, charset, type) {
            var value = defaultDecoder(str, defaultDecoder, charset);
            return type === 'key' && value === 'x' ? 'a[]' : value;
        };
        st.deepEqual(qs.parse('a[]=1&a=2&x=3', { decoder: renamingDecoder }), { a: ['1', '2', '3'] }, 'a key the decoder renames to the [] spelling');

        var numericDecoder = function (str, defaultDecoder, charset, type) {
            var value = defaultDecoder(str, defaultDecoder, charset);
            return type === 'key' && value === 'n' ? 5 : value;
        };
        st.deepEqual(qs.parse('5[]=x&n=y&5[]=z', { decoder: numericDecoder }), { 5: ['x', 'y', 'z'] }, 'a number key from the decoder');

        st.end();
    });

    t.test('plain and [] values for the same key keep input order with an array the caller supplied', function (st) {
        var emptyValue = ['E'];
        st.deepEqual(
            qs.parse('a&a[]=x&a', { strictEmptyHandling: true, emptyValue: emptyValue }),
            { a: ['E', 'x', 'E'] },
            'the same `emptyValue` twice'
        );
        st.deepEqual(
            qs.parse('a&a[]=x&a=y', { strictEmptyHandling: true, emptyValue: Object.freeze(['E']) }),
            { a: ['E', 'x', 'y'] },
            'a frozen `emptyValue`'
        );

        var shared = ['s'];
        var decoder = function (str, defaultDecoder, charset, type) {
            return type === 'value' && str === 'S' ? shared : defaultDecoder(str, defaultDecoder, charset);
        };
        st.deepEqual(qs.parse('a=S&a[]=x&a=S', { decoder: decoder }), { a: ['s', 'x', 's'] }, 'the same decoder array twice');

        st.end();
    });

    t.test('an array past the limit merges another array the way an array does', function (st) {
        st.deepEqual(
            qs.parse('a[]=z&a=x&a=y', { arrayLimit: 1 }),
            { a: { 0: 'z', 1: 'x', 2: 'y' } },
            'plain values that overflow after a [] value are appended, not merged into index 0'
        );
        st.deepEqual(
            qs.parse('a[0]=v0&a=v1&a=v2&a[]=v3', { arrayLimit: 1 }),
            { a: { 0: 'v0', 1: 'v1', 2: 'v2', 3: 'v3' } },
            'an indexed value, then plain values, then a [] value, all in order'
        );
        st.deepEqual(
            qs.parse('a=x&a=y&a=z&a[1]=w', { arrayLimit: 2 }),
            { a: { 0: 'x', 1: 'y', 2: 'z', 3: 'w' } },
            'an explicit index that is taken is appended, as it is below the limit'
        );
        st.deepEqual(
            qs.parse('a=v0&a[5]=v1&a[2]=v2&a[]=v3', { arrayLimit: 1 }),
            { a: { 0: 'v0', 2: 'v2', 5: 'v1', 6: 'v3' } },
            'filling a free index below the highest one does not move where the next value goes'
        );
        st.deepEqual(
            qs.parse('a[0][b]=1&a[1]=y&a[]=z&a[0][c]=2', { arrayLimit: 1 }),
            { a: { 0: { b: '1', c: '2' }, 1: 'y', 2: 'z' } },
            'objects at the same index still merge'
        );
        st.deepEqual(
            qs.parse('a=v0&a=v1&a[][x]=y', { arrayLimit: 1 }),
            { a: { 0: 'v0', 1: 'v1', 2: { x: 'y' } } },
            'an object is appended rather than merged into a plain value'
        );
        st.deepEqual(
            qs.parse('a=,x&a[0]=y', { arrayLimit: 1, comma: true }),
            { a: { 0: '', 1: 'x', 2: 'y' } },
            'an empty comma value is kept'
        );
        st.deepEqual(
            qs.parse('[a]=0&a[25]=v3&a[0]=v4', { arrayLimit: 20 }),
            { a: { 0: '0', 25: 'v3', 26: 'v4' } },
            'an array that a sparse index pushes past the limit is merged as an array'
        );
        st.deepEqual(
            qs.parse('a[y]=v0&a=v1&a[2]=v2&a[]=v3', { arrayLimit: 2 }),
            { a: { 0: [{ y: 'v0' }, 'v3'], 1: 'v1', 2: 'v2' } },
            'a container from a strictMerge conflict still merges by index'
        );

        var withNamed = ['q'];
        withNamed.extra = 'e';
        st.deepEqual(
            qs.parse({ 'a[]': ['y', 'z'], a: withNamed }, { arrayLimit: 1 }),
            { a: { 0: 'y', 1: 'z', 2: 'q', extra: 'e' } },
            'an input array with a named property is merged as an array'
        );

        var namedThenIndexed = ['q'];
        namedThenIndexed.extra = 'e';
        st.deepEqual(
            qs.parse({ 'a[]': ['y', 'z'], a: namedThenIndexed, 'a[1]': 'w' }, { arrayLimit: 1 }),
            { a: { 0: 'y', 1: { 0: 'z', 1: 'w' }, 2: 'q', extra: 'e' } },
            'once it holds a named key, it merges like an object'
        );

        var negativeThenIndexed = ['q'];
        negativeThenIndexed[-1] = 'n';
        st.deepEqual(
            qs.parse({ 'a[]': ['y', 'z'], a: negativeThenIndexed, 'a[1]': 'w' }, { arrayLimit: 1 }),
            { a: { '-1': 'n', 0: 'y', 1: { 0: 'z', 1: 'w' }, 2: 'q' } },
            'a negative index is a named key'
        );

        st.end();
    });

    t.test('empty value is kept when it collides with an object', function (st) {
        st.deepEqual(
            qs.parse('m[a]=1&m='),
            { m: [{ a: '1' }, ''] },
            'an empty value wraps with the object instead of being dropped (#647)'
        );
        st.deepEqual(
            qs.parse('m=&m[a]=1'),
            { m: ['', { a: '1' }] },
            'the empty value first wraps (already worked)'
        );
        st.deepEqual(
            qs.parse('a[b][c]=1&a[b]='),
            { a: { b: [{ c: '1' }, ''] } },
            'an empty value wraps with a nested object'
        );
        st.deepEqual(
            qs.parse('a[a]=x&a.a=', { allowDots: true }),
            { a: { a: ['x', ''] } },
            'a dotted empty value wraps with the object'
        );
        st.deepEqual(
            qs.parse('m[a]=1&m', { strictNullHandling: true }),
            { m: [{ a: '1' }, null] },
            'a null value wraps with the object instead of being dropped'
        );
        st.deepEqual(
            qs.parse({ 'm[a]': '1', m: 0 }),
            { m: [{ a: '1' }, 0] },
            'a falsy object-input value wraps with the object instead of being dropped'
        );
        st.end();
    });

    t.test('array brackets with plain value - under limit', function (st) {
        st.deepEqual(
            qs.parse('a[]=b&a=c', { arrayLimit: 20 }),
            { a: ['b', 'c'] },
            '[] combined with plain value stays as array under limit'
        );
        st.end();
    });

    t.test('plain value with array index - under limit', function (st) {
        st.deepEqual(
            qs.parse('a=b&a[0]=c', { arrayLimit: 20 }),
            { a: ['b', 'c'] },
            'plain value combined with [0] stays as array under limit'
        );
        st.end();
    });

    t.test('multiple plain values with duplicates combine', function (st) {
        st.deepEqual(
            qs.parse('a=b&a=c&a=d', { arrayLimit: 20 }),
            { a: ['b', 'c', 'd'] },
            'duplicate plain keys combine into array'
        );
        st.end();
    });

    t.test('multiple plain values exceeding limit', function (st) {
        // 3 elements (indices 0-2), max index 2 > limit 1
        st.deepEqual(
            qs.parse('a=b&a=c&a=d', { arrayLimit: 1 }),
            { a: { 0: 'b', 1: 'c', 2: 'd' } },
            'duplicate plain keys convert to object when exceeding limit'
        );
        st.end();
    });

    t.test('a plain value and an index past arrayLimit', function (st) {
        st.deepEqual(qs.parse('m[20]=y&m=x'), { m: { 20: 'y', 21: 'x' } }, 'a plain value after the index appends');
        st.deepEqual(qs.parse('m=x&m[20]=y&m=w'), { m: { 0: 'x', 1: 'w', 20: 'y' } }, 'repeated plain values combine first');
        st.deepEqual(qs.parse('m=x&m[0]=y', { arrayLimit: 0 }), { m: { 0: 'x', 1: 'y' } }, 'an index of 0 shifts');
        st.deepEqual(qs.parse('m=x&m[]=y', { arrayLimit: 0 }), { m: { 0: 'x', 1: 'y' } }, 'an append shifts');
        st['throws'](
            function () { qs.parse('m=x&m[20]=y', { throwOnLimitExceeded: true }); },
            new RangeError('Array limit exceeded. Only 20 elements allowed in an array.'),
            'throws with throwOnLimitExceeded'
        );
        st.end();
    });

    t.test('a plain value before an index past arrayLimit keeps the index as the key', function (st) {
        st.deepEqual(qs.parse('m=x&m[20]=y'), { m: { 0: 'x', 20: 'y' } });
        st.deepEqual(qs.parse('m=x&m[20]=y&m[21]=z'), { m: { 0: 'x', 20: 'y', 21: 'z' } }, 'a later index does not collide');
        st.deepEqual(qs.parse('m=x&m[21]=z&m[20]=y'), { m: { 0: 'x', 20: 'y', 21: 'z' } }, 'index order does not matter');
        st.deepEqual(qs.parse('m=x&m[1]=y', { arrayLimit: 0 }), { m: { 0: 'x', 1: 'y' } }, 'at arrayLimit 0');
        st.deepEqual(qs.parse('m[k]=x&m[k][20]=y'), { m: { k: { 0: 'x', 20: 'y' } } }, 'nested');
        st.deepEqual(qs.parse('m=x&m[20][b]=y'), { m: { 0: 'x', 20: { b: 'y' } } }, 'an object at the index');
        st.deepEqual(qs.parse({ m: 'x', 'm[20]': 'y' }), { m: { 0: 'x', 20: 'y' } }, 'object input');
        st.deepEqual(
            qs.parse('m=x&m[20]=y', { plainObjects: true }),
            { __proto__: null, m: { __proto__: null, 0: 'x', 20: 'y' } },
            'plainObjects'
        );
        st.end();
    });

    t.test('mixed notation produces consistent results when arrayLimit is exceeded', function (st) {
        var expected = { a: { 0: 'b', 1: 'c', 2: 'd' } };

        st.deepEqual(
            qs.parse('a[]=b&a[1]=c&a=d', { arrayLimit: -1 }),
            expected,
            'arrayLimit -1'
        );

        st.deepEqual(
            qs.parse('a[]=b&a[1]=c&a=d', { arrayLimit: 0 }),
            expected,
            'arrayLimit 0'
        );

        st.deepEqual(
            qs.parse('a[]=b&a[1]=c&a=d', { arrayLimit: 1 }),
            expected,
            'arrayLimit 1'
        );

        st.end();
    });

    t.test('uses existing array length for currentArrayLength when parsing object input with bracket keys', function (st) {
        var input = {};
        var arr = ['x', 'y'];
        arr.a = ['z', 'w'];
        input['a[]'] = arr;
        st.deepEqual(qs.parse(input), { a: ['x', 'y'] }, 'parses object input with bracket keys using existing array values');
        st.end();
    });

    t.test('throws with singular message when object input bracket key exceeds arrayLimit of 1', function (st) {
        var input = {};
        var arr = ['x'];
        arr.a = ['z', 'w'];
        input['a[]'] = arr;
        st['throws'](
            function () {
                qs.parse(input, { throwOnLimitExceeded: true, arrayLimit: 1 });
            },
            new RangeError('Array limit exceeded. Only 1 element allowed in an array.'),
            'throws singular error for object input exceeding arrayLimit 1'
        );
        st.end();
    });

    t.end();
});

test('containers the caller supplies are not changed', function (t) {
    var decodeTo = function (map, opts) {
        var options = opts || {};
        options.decoder = function (str, defaultDecoder, charset, type) {
            return type === 'value' && Object.prototype.hasOwnProperty.call(map, str) ? map[str] : defaultDecoder(str, defaultDecoder, charset);
        };
        return options;
    };

    t.test('an object a decoder returns more than once', function (st) {
        var cached = { k: 'v' };
        var options = decodeTo({ S: cached });

        st.deepEqual(qs.parse('a=S&a[added]=1', options), { a: { k: 'v', added: '1' } }, 'is merged into');
        st.deepEqual(cached, { k: 'v' }, 'is not changed');
        st.deepEqual(qs.parse('b=S', options), { b: { k: 'v' } }, 'so a later parse does not see the earlier one');

        for (var i = 0; i < 3; i++) {
            st.deepEqual(
                qs.parse('a=S&a=S&a[]=S&a[]=S&a[x]=1', options),
                { a: { 0: { k: ['v', 'v', 'v'] }, 1: { k: ['v', 'v', 'v'] }, x: '1' } },
                'merged into itself gives the same result every time: ' + i
            );
        }
        st.deepEqual(cached, { k: 'v' }, 'and is still not changed');

        st.deepEqual(
            qs.parse('a=S&a=S&a=S&a[]=S&a[]=S&a[]=S&a[x]=1', options),
            { a: { 0: { k: ['v', 'v', 'v', 'v'] }, 1: { k: ['v', 'v', 'v', 'v'] }, 2: { k: ['v', 'v', 'v', 'v'] }, x: '1' } },
            'each repetition in one parse adds one value, rather than doubling them'
        );

        st.deepEqual(
            qs.parse('a=S&b=S&a[x]=1', options),
            { a: { k: 'v', x: '1' }, b: { k: 'v', x: '1' } },
            'every key that holds it in one parse holds the merged copy'
        );

        st.end();
    });

    t.test('an overflow object from an earlier parse that a decoder returns', function (st) {
        var over = qs.parse('z[]=1&z[]=2&z[]=3', { arrayLimit: 1 }).z;
        var options = decodeTo({ B: over }, { arrayLimit: 1 });

        st.deepEqual(qs.parse('a=B&a[]=x&a=y', options), { a: { 0: '1', 1: '2', 2: '3', 3: 'x', 4: 'y' } }, 'is appended to once per value, in order');
        st.deepEqual(qs.parse('a=B&a=y', options), { a: { 0: '1', 1: '2', 2: '3', 3: 'y' } }, 'is appended to as an overflow object');
        st.deepEqual(over, { 0: '1', 1: '2', 2: '3' }, 'is not changed');

        st.end();
    });

    t.test('an object or overflow object passed as `emptyValue`', function (st) {
        var emptyValue = { k: 'v' };
        st.deepEqual(
            qs.parse('a&a[added]=1&b', { strictEmptyHandling: true, emptyValue: emptyValue }),
            { a: { k: 'v', added: '1' }, b: { k: 'v', added: '1' } },
            'is merged into'
        );
        st.deepEqual(emptyValue, { k: 'v' }, 'is not changed');

        var over = qs.parse('z[]=1&z[]=2&z[]=3', { arrayLimit: 1 }).z;
        st.deepEqual(
            qs.parse('a&a[]=x&a=y', { arrayLimit: 1, strictEmptyHandling: true, emptyValue: over }),
            { a: { 0: '1', 1: '2', 2: '3', 3: 'x', 4: 'y' } },
            'an overflow object is appended to once per value, in order'
        );
        st.deepEqual(over, { 0: '1', 1: '2', 2: '3' }, 'and is not changed');

        st.end();
    });

    t.test('object input that holds one object in more than one place', function (st) {
        var shared = { k: 'v' };
        st.deepEqual(
            qs.parse({ a: [shared, shared], 'a[]': [shared, shared], 'a[x]': '1' }),
            { a: { 0: { k: ['v', 'v', 'v'] }, 1: { k: ['v', 'v', 'v'] }, x: '1' } },
            'each merge adds one value, rather than doubling them'
        );
        st.deepEqual(shared, { k: 'v' }, 'the input object is not changed');

        st.end();
    });

    t.test('an array and a null-prototype object a decoder returns', function (st) {
        var arr = ['p'];
        st.deepEqual(qs.parse('a=A&a[1]=q', decodeTo({ A: arr })), { a: ['p', 'q'] }, 'an array is merged into');
        var twoKeys = qs.parse('a=A&b=A&a[1]=q', decodeTo({ A: arr }));
        st.deepEqual(twoKeys, { a: ['p', 'q'], b: ['p', 'q'] }, 'every key that holds the array holds the merged elements');
        st.equal(twoKeys.a, twoKeys.b, 'in one copy');
        st.deepEqual(arr, ['p'], 'the array is not changed');

        var nullProto = { __proto__: null, z: '1' };
        var fromNullProto = qs.parse('a=N&a[x]=1', decodeTo({ N: nullProto }));
        st.deepEqual(fromNullProto.a, { __proto__: null, z: '1', x: '1' }, 'a null-prototype object is merged into');
        st.equal(Object.getPrototypeOf(fromNullProto.a), null, 'and stays null-prototype');
        st.deepEqual(Object.keys(nullProto), ['z'], 'the null-prototype object is not changed');

        var frozen = Object.freeze({ k: 'v' });
        st.deepEqual(qs.parse('a=F&a[x]=1', decodeTo({ F: frozen })), { a: { k: 'v', x: '1' } }, 'a frozen object is merged into without throwing');

        var sparse = [];
        sparse[1] = 'd';
        var holder = { x: sparse };
        st.deepEqual(qs.parse('a=D', decodeTo({ D: holder })), { a: { x: ['d'] } }, 'an array inside an object is compacted');
        st.equal(holder.x, sparse, 'without replacing the array inside the object');

        st.end();
    });

    t.test('containers inside an object or array a decoder returns', function (st) {
        var outer = { o: { k: 'v' }, l: ['p'] };
        st.deepEqual(qs.parse('a=S&a[o][x]=1', decodeTo({ S: outer })), { a: { o: { k: 'v', x: '1' }, l: ['p'] } }, 'an object inside an object is merged into');
        st.deepEqual(qs.parse('a=S&a[l][]=q', decodeTo({ S: outer })), { a: { o: { k: 'v' }, l: ['p', 'q'] } }, 'an array inside an object is appended to');
        st.deepEqual(outer, { o: { k: 'v' }, l: ['p'] }, 'neither is changed');

        var list = [{ q: '1' }, ['r']];
        st.deepEqual(qs.parse('a[0]=x&a=X', decodeTo({ X: list })), { a: ['x', { 0: 'r', q: '1' }] }, 'an object moved out of an array is merged into');
        st.deepEqual(qs.parse('a=X&a=v&a[0][z]=2', decodeTo({ X: [{ q: '1' }] })), { a: [{ q: '1', z: '2' }, 'v'] }, 'an object in an array that is combined is merged into');
        st.deepEqual(list, [{ q: '1' }, ['r']], 'neither is changed');

        st.end();
    });

    t.test('with `allowSparse`', function (st) {
        var cached = { k: 'v' };
        var twoKeys = qs.parse('a=S&b=S&a[x]=1', decodeTo({ S: cached }, { allowSparse: true }));
        st.deepEqual(twoKeys, { a: { k: 'v', x: '1' }, b: { k: 'v', x: '1' } }, 'every key that holds an object holds the merged copy');
        st.equal(twoKeys.a, twoKeys.b, 'in one copy');
        st.deepEqual(cached, { k: 'v' }, 'the object is not changed');

        var arr = ['p'];
        st.deepEqual(qs.parse('a=A&b=A&a[1]=q', decodeTo({ A: arr }, { allowSparse: true })), { a: ['p', 'q'], b: ['p', 'q'] }, 'every key that holds an array holds the merged copy');
        st.deepEqual(arr, ['p'], 'the array is not changed');

        var inner = { k: 'v' };
        var holder = [inner];
        st.deepEqual(
            qs.parse('a=H&b=I&b[x]=1', decodeTo({ H: holder, I: inner }, { allowSparse: true })),
            { a: [{ k: 'v', x: '1' }], b: { k: 'v', x: '1' } },
            'an array holding an object that is merged into holds the merged copy'
        );
        st.deepEqual(holder, [{ k: 'v' }], 'the array is not changed');
        st.equal(holder[0], inner, 'and still holds the object');
        st.deepEqual(inner, { k: 'v' }, 'the object is not changed');

        var cyclic = { k: 'v' };
        cyclic.self = cyclic;
        var merged = qs.parse('a=C&a[x]=1', decodeTo({ C: cyclic }, { allowSparse: true }));
        st.equal(merged.a.self, merged.a, 'the merged copy of a cyclic object keeps the cycle');
        st.deepEqual(Object.keys(cyclic), ['k', 'self'], 'the cyclic object is not changed');

        st.end();
    });

    t.test('a not concat-spreadable array a decoder returns', { skip: !v.hasSymbols || typeof Symbol.isConcatSpreadable !== 'symbol' || [].concat(Object.defineProperty([], Symbol.isConcatSpreadable, { value: false })).length !== 1 }, function (st) {
        var unspreadable = ['p'];
        unspreadable[Symbol.isConcatSpreadable] = false;
        st.deepEqual(
            qs.parse('a=U&[a]=x', decodeTo({ U: unspreadable }, { arrayLimit: 1 })),
            { a: { 0: ['p'], 1: 'x' } },
            'stays not concat-spreadable when a value is appended past `arrayLimit`'
        );
        st.deepEqual(unspreadable, ['p'], 'is not changed');

        st.end();
    });

    t.test('a `strictMerge` conflict container and a named overflow object from an earlier parse', function (st) {
        var conflict = qs.parse('a[b]=c&a=d&a[e]=f').a;
        st.deepEqual(qs.parse('x=C&[x]=g', decodeTo({ C: conflict })), { x: { 0: { b: 'c' }, 1: 'd', 2: 'g', e: 'f' } }, 'a conflict container is appended to');
        st.deepEqual(conflict, { 0: { b: 'c' }, 1: 'd', e: 'f' }, 'the conflict container is not changed');

        var named = qs.parse('a[25]=x&a[n]=y').a;
        st.deepEqual(qs.parse('b=Q&b[30]=z', decodeTo({ Q: named })), { b: { 25: 'x', 30: 'z', n: 'y' } }, 'a named overflow object is merged into');
        st.deepEqual(named, { 25: 'x', n: 'y' }, 'the named overflow object is not changed');

        var namedOver = qs.parse('a[]=1&a[]=2&a[]=3&a[n]=y', { arrayLimit: 1 }).a;
        st.deepEqual(
            qs.parse('b=Q&[b][]=z', decodeTo({ Q: namedOver }, { arrayLimit: 1 })),
            { b: { 0: { 0: '1', 1: 'z' }, 1: '2', 2: '3', n: 'y' } },
            'a copy of a named overflow object is still merged into as one'
        );
        st.deepEqual(namedOver, { 0: '1', 1: '2', 2: '3', n: 'y' }, 'and the named overflow object is not changed');

        st.end();
    });

    t.test('a cyclic object a decoder returns', function (st) {
        var cyclic = { k: 'v' };
        cyclic.self = cyclic;
        var options = decodeTo({ C: cyclic });

        var merged = qs.parse('a=C&a[x]=1', options);
        st.deepEqual(Object.keys(merged.a), ['k', 'self', 'x'], 'is merged into');
        st.equal(merged.a.self, merged.a, 'the merged copy keeps the cycle');

        var repeated = qs.parse('a=C&a=C&a[]=C&a[]=C&a[x]=1', options);
        st.deepEqual(repeated.a[0].k, ['v', 'v', 'v'], 'merged into itself');
        st.equal(repeated.a[0].self, repeated.a[0], 'keeps its cycle');
        st.deepEqual(Object.keys(cyclic), ['k', 'self'], 'is not changed');
        st.equal(cyclic.self, cyclic, 'and keeps its own cycle');

        st.end();
    });

    t.end();
});
