const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../index.js'), 'utf8');
function render(session, selected = null, error = null) {
    const states = [error, selected?.uri ?? null, session, selected, true, null, false];
    let index = 0;
    const React = { createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
        useState: () => [states[index++], () => {}], useRef: value => ({ current: value }),
        useCallback: fn => fn, useEffect() {}, useLayoutEffect() {} };
    const context = vm.createContext({ Spicetify: { React } });
    vm.runInContext(source + '\nthis.render = AlbumMode;', context);
    const nodes = [];
    function walk(node) { if (!node || typeof node !== 'object') return; nodes.push(node); node.children?.flat(Infinity).forEach(walk); }
    walk(context.render());
    return nodes;
}
const album = { uri: 'spotify:album:a', name: 'Selected album', artists: { items: [] }, tracks: [] };
const home = nodes => nodes.find(n => n.children?.some(c => c?.type?.name === 'AlbumHome'));
test('selecting an album immediately hides discovery before playback has loaded', () => {
    const nodes = render(null, album);
    assert.equal(home(nodes).props.hidden, true);
    assert.ok(nodes.some(n => n.type === 'aside'));
    assert.ok(nodes.some(n => n.children?.includes('Preparing your album…')));
});
test('listening and completed albums both keep tracks and sidebar available', () => {
    for (const status of ['listening', 'complete']) {
        const nodes = render({ status, album });
        assert.equal(home(nodes).props.hidden, true);
        assert.ok(nodes.some(n => n.type?.name === 'AlbumTrackList'));
        assert.ok(nodes.some(n => n.type?.name === 'AlbumRecommendations'));
    }
});
test('no active album shows discovery and preserves startup failure feedback', () => {
    const nodes = render(null, null, 'Playback failed');
    assert.equal(home(nodes).props.hidden, false);
    assert.ok(!nodes.some(n => n.type === 'aside'));
    assert.ok(nodes.some(n => n.props.role === 'alert' && n.children.includes('Playback failed')));
});
