// Bezstratny format transportowy. Czas pozostaje tą samą liczbą IEEE-754.
const replayCodec = (() => {
    const types = ['collect', 'place', 'upgrade', 'repair', 'remove', 'hit', 'speed', 'secret', 'upgradeLawnmower'];
    const fields = [['tileId'], ['tileId', 'item'], ['tileId', 'objectId'], ['tileId', 'objectId'], ['tileId'], ['enemyId'], ['speed'], [], []];
    const maxEvents = 200000;
    function encode(event) {
        const code = types.indexOf(event.type);
        if (code < 0 || Object.keys(event).length !== fields[code].length + 2) throw new TypeError('Nieprawidłowa akcja.');
        return [event.at, code, ...fields[code].map(key => event[key])];
    }
    function pack(replay) {
        return { format: 'compact-v1', events: replay.events.map(encode), endMs: replay.endMs };
    }
    function unpack(replay) {
        if (!replay || !Array.isArray(replay.events) || replay.events.length > maxEvents) throw new TypeError('Nieprawidłowy replay.');
        if (replay.format === undefined) return replay;
        if (replay.format !== 'compact-v1' || Object.keys(replay).length !== 3) throw new TypeError('Nieprawidłowy format replay.');
        return { endMs: replay.endMs, events: replay.events.map(row => {
            if (!Array.isArray(row) || !Number.isInteger(row[1]) || row[1] < 0 || row[1] >= types.length ||
                row.length !== fields[row[1]].length + 2) throw new TypeError('Nieprawidłowa akcja.');
            const event = { at: row[0], type: types[row[1]] };
            fields[row[1]].forEach((key, index) => { event[key] = row[index + 2]; });
            return event;
        }) };
    }
    return { encode, pack, unpack, maxEvents };
})();
if (typeof module !== 'undefined') module.exports = replayCodec;
