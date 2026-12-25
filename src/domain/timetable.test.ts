import { describe, it, expect } from 'vitest';
import { bandHeights, closeOf, dayBefore, distance, flattest, kindOf, layOut, months, pathData, placeWords, standingByDay, story, strikes, turnsBack, undatedData, type Band, type Journey, type Step, type Word } from './timetable';

const j = (path: Step[], more: Partial<Journey> = {}): Journey => ({ created: path[0][0], path, ...more });
/** 24/12/2026, 18:00 in India: three quarters of the day are over. */
const NOW = '2026-12-24T12:30:00.000Z';
const rows = ['NEW', 'FOLLOW_UP', 'QUALIFIED', 'DISQUALIFIED', 'ACTIVE', 'RETURNED_TO_DOCUMENTATION', 'PENDING_PROCESS_REVIEW'];
const bands = new Map<string, Band>(rows.map((s, i) => [s, { top: i * 80, height: 80 }]));
const draw = (journeys: Journey[], more = {}) => layOut(journeys, { bands, width: 900, days: 90, pitch: 6, ...more });
const inBand = (station: string, y: number) => { const b = bands.get(station)!; return y > b.top && y < b.top + b.height; };

describe('one line per client', () => {
  it('waits flat until today and moves on a short slant that ends on the recorded date', () => {
    const [{ points, end }] = draw([j([[60, 'NEW'], [40, 'FOLLOW_UP']])]);
    expect(points.map(p => p.x)).toEqual([300, 491, 500, 900]);
    expect([points[0].y === points[1].y, points[2].y === points[3].y, inBand('NEW', points[0].y), inBand('FOLLOW_UP', points[3].y)]).toEqual([true, true, true, true]);
    expect(end).toBeUndefined();
  });

  it('gives ten waiting clients ten lanes, six pixels apart, the newest on top', () => {
    const drawn = draw(Array.from({ length: 10 }, (_, i) => j([[50 + i, 'FOLLOW_UP']])));
    const ys = drawn.map(d => d.points.at(-1)!.y);
    expect(ys.slice(1).map((y, i) => y - ys[i])).toEqual(Array(9).fill(6));
  });

  it('lets a client who left share a lane, but never one that was taken at the time', () => {
    const y = (d: ReturnType<typeof draw>[number]) => d.points[0].y;
    const [now, before, during] = draw([j([[30, 'NEW']]), j([[80, 'NEW'], [50, 'FOLLOW_UP']]), j([[40, 'NEW'], [20, 'FOLLOW_UP']])]);
    expect(y(before)).toBe(y(now));
    expect(y(during)).not.toBe(y(now));
  });

  it('stops lost and closed journeys where they ended', () => {
    const [lost, closed] = draw([j([[60, 'NEW'], [40, 'DISQUALIFIED']], { lost: 1 }), j([[60, 'QUALIFIED'], [50, 'ACTIVE'], [20, 'CLOSED']], { won: 50 })]);
    expect([lost.end, lost.points.at(-1)!.x, lost.kind]).toEqual(['stop', 500, 'lost']);
    expect([closed.end, closed.points.at(-1)!.x, inBand('ACTIVE', closed.points.at(-1)!.y)]).toEqual(['stop', 700, true]);
  });

  it('turns back up when a case is returned, and only then', () => {
    const [back, on, sideways] = draw([
      j([[60, 'ACTIVE'], [30, 'PENDING_PROCESS_REVIEW'], [10, 'RETURNED_TO_DOCUMENTATION']]), j([[60, 'NEW'], [30, 'QUALIFIED']]), j([[60, 'INTERESTED'], [30, 'FOLLOW_UP']]),
    ]);
    const [[from, to]] = turnsBack(back.points);
    expect(to.y).toBeLessThan(from.y);
    expect([turnsBack(on.points), turnsBack(sideways.points)]).toEqual([[], []]);
  });

  it('keeps a move without a date apart from the recorded line', () => {
    const [{ points }] = draw([j([[50, 'NEW'], [0, 'QUALIFIED', 1]])]);
    expect(pathData(points)).toMatch(/^M900 ([\d.]+)L900 \1M400 ([\d.]+)L400 \2$/);
    expect(undatedData(points)).toMatch(/^M400 [\d.]+L900 [\d.]+$/);
  });

  it('gives a deal 2 to 12 pixels by its value, and one without a value the plain line', () => {
    const drawn = draw([j([[9, 'FOLLOW_UP']], { value: 1_000_000 }), j([[8, 'FOLLOW_UP']], { value: 500_000 }), j([[7, 'FOLLOW_UP']])], { weighted: true });
    expect(drawn.map(d => d.width)).toEqual([12, 7, 1.5]);
    const [a, b, c] = drawn.map(d => d.points.at(-1)!.y);
    expect([a - b >= 9.5, b - c >= 4]).toEqual([true, true]); // thick lines do not cover each other
  });

  it('thins every deal by the same factor when a station cannot hold them', () => {
    const drawn = draw(Array.from({ length: 30 }, (_, i) => j([[9 + i, 'FOLLOW_UP']], { value: i % 2 ? 1_000_000 : 500_000 })), { weighted: true });
    const ys = drawn.map(d => d.points.at(-1)!.y);
    expect(drawn[1].width / drawn[0].width).toBeCloseTo(12 / 7);
    expect(ys.every(y => inBand('FOLLOW_UP', y))).toBe(true);
  });

  it('starts won journeys together and ends each after its own number of days', () => {
    const drawn = draw([j([[130, 'NEW'], [80, 'QUALIFIED'], [70, 'ACTIVE']], { won: 70 }), j([[30, 'NEW'], [10, 'ACTIVE'], [5, 'PENDING_PROCESS_REVIEW']], { won: 10 })], { shared: true });
    expect(drawn.map(d => [d.points[0].x, d.points.at(-1)!.x, d.win?.x])).toEqual([[0, 600, 600], [0, 200, 200]]);
    // Same number of points as in the other views, so the line can move there.
    expect(drawn.map(d => d.points.length)).toEqual([6, 6]);
  });

  it('keeps four pixels between those waiting now, however many past clients need a lane', () => {
    const low = new Map<string, Band>([['ACTIVE', { top: 0, height: 33 }]]);
    const now = Array.from({ length: 5 }, (_, i) => j([[80 + i, 'ACTIVE']])), past = Array.from({ length: 9 }, (_, i) => j([[60 - i, 'ACTIVE'], [5, 'CLOSED']]));
    const ys = layOut([...now, ...past], { bands: low, width: 900, days: 90, pitch: 4.98 }).map(d => d.points[0].y);
    expect(ys.slice(1, 5).map((y, i) => y - ys[i])).toEqual([4, 4, 4, 4]);
    expect(ys.slice(5).every(y => y > ys[4] && y < 33)).toBe(true);
  });

  it('draws deals of the same value beside each other, not on top', () => {
    const drawn = draw(Array.from({ length: 3 }, (_, i) => j([[9 + i, 'FOLLOW_UP']], { value: 500_000 })), { weighted: true });
    const ys = drawn.map(d => d.points.at(-1)!.y);
    expect(ys.slice(1).every((y, i) => y - ys[i] >= drawn[0].width)).toBe(true);
  });

  it('survives an empty timetable', () => { expect(draw([])).toEqual([]); });

  it('knows which deals count as won, lost or open', () => {
    expect([j([[9, 'NEW']]), j([[9, 'NEW'], [3, 'WON']], { won: 3 }), j([[9, 'DISQUALIFIED']], { lost: 1 }), j([[200, 'ACTIVE']])].map(kindOf)).toEqual(['open', 'won', 'lost', 'case']);
  });
});

describe('who stood where on an earlier day', () => {
  const data = { now: NOW, days: 90, named: null, journeys: [j([[60, 'NEW'], [40, 'FOLLOW_UP']]), j([[10, 'NEW']]), j([[50, 'NEW'], [0, 'QUALIFIED', 1]])] };

  it('counts at the close of the Indian day', () => {
    expect(dayBefore(NOW, 1).toISOString().slice(0, 10)).toBe('2026-12-23');
    expect([closeOf(NOW, 0), closeOf(NOW, 1), closeOf(NOW, 3)]).toEqual([0, 0.75, 2.75]);
    const at = standingByDay(data);
    expect(at).toHaveLength(91);
    expect(at[0]).toEqual({ FOLLOW_UP: 1, NEW: 1, QUALIFIED: 1 });
    expect(at[1]).toEqual({ FOLLOW_UP: 1, NEW: 2 }); // no date for that move: counted where the client last was
    expect(at[20]).toEqual({ FOLLOW_UP: 1, NEW: 1 });
    expect(at[45]).toEqual({ NEW: 2 });
    expect(at[70]).toEqual({});
  });

  it('marks where each month begins', () => {
    expect(months(NOW, 90)).toEqual([{ ago: 84.75, name: 'October' }, { ago: 53.75, name: 'November' }, { ago: 23.75, name: 'December' }]);
  });
});

describe('finding and naming a line', () => {
  const points = [{ x: -50, y: 10 }, { x: 40, y: 10 }, { x: 48, y: 60 }, { x: 300, y: 60 }];
  it('knows when a line runs through a word: along it, across it, past it', () => {
    const word = { from: 100, to: 160, y: 50 };
    expect([[{ x: 0, y: 52 }, { x: 300, y: 52 }], [{ x: 130, y: 0 }, { x: 130, y: 90 }], [{ x: 0, y: 62 }, { x: 300, y: 62 }], [{ x: 170, y: 0 }, { x: 180, y: 90 }]].map(l => strikes(l, word)))
      .toEqual([true, true, false, false]);
  });
  it('measures to the nearest stretch', () => { expect([distance(points, 100, 64), distance(points, 400, 60)]).toEqual([4, 100]); });
  it('names the line on its longest visible wait', () => { expect(flattest(points, 300)).toEqual({ x: 174, y: 60 }); });
});

describe('rows', () => {
  it('leaves every waiting client six pixels, and closes up when there are too many', () => {
    expect(bandHeights([1, 10, 3], 400, 26)).toEqual({ heights: [26, 68, 26], pitch: 6 });
    const many = bandHeights([50, 500, 200], 400, 26);
    expect(many.heights.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(400);
    expect(many.heights[1]).toBeGreaterThan(many.heights[2]);
  });

  it.each([12, 13, 14])('keeps ten waiting clients ten lines, 4 px apart or more, when every sales stage is in use: %i stations', n => {
    const { heights, pitch } = bandHeights([10, ...Array(n - 1).fill(1)]);
    const ys = layOut(Array.from({ length: 10 }, (_, i) => j([[50 + i, 'NEW']])), { bands: new Map([['NEW', { top: 0, height: heights[0] }]]), width: 900, days: 90, pitch }).map(d => d.points[0].y);
    expect(Math.min(...ys.slice(1).map((y, i) => y - ys[i]))).toBeGreaterThanOrEqual(4);
    expect([Math.min(...heights), heights.reduce((a, b) => a + b, 0) <= 300]).toEqual([18, true]);
  });

  it('stops closing up once every row is at its least height', () => { expect(bandHeights(Array(19).fill(1))).toEqual({ heights: Array(19).fill(18), pitch: 6 }); });
});

describe('the journey in words', () => {
  it.each<[string, Journey]>([
    ['New for 2 days, Follow-Up for 44 days so far.', j([[46, 'NEW'], [44, 'FOLLOW_UP']])],
    ['Follow-Up for 134 days so far.', j([[134, 'FOLLOW_UP']], { created: 140 })],
    ['New for under a day, Qualified for 1 day so far.', j([[1.9, 'NEW'], [1.2, 'QUALIFIED']])],
    ['New for 3 days, Qualified for 17 days, Documentation for 8 days so far. Won in 20 days.', j([[28, 'NEW'], [25, 'QUALIFIED'], [8, 'ACTIVE']], { won: 8 })],
    ['New for 3 days, Qualified for 17 days, won in 20 days.', j([[28, 'NEW'], [25, 'QUALIFIED'], [8, 'WON']], { won: 8 })],
    ['New for 20 days, disqualified 37 days ago.', j([[57, 'NEW'], [37, 'DISQUALIFIED']], { lost: 1 })],
    ['New from 50 days ago, now Qualified, date not recorded.', j([[50, 'NEW'], [0, 'QUALIFIED', 1]])],
    ['Waiting for Process for 12 days, Returned by Process for 12 days so far.', j([[24, 'PENDING_PROCESS_REVIEW'], [12, 'RETURNED_TO_DOCUMENTATION']])],
  ])('%s', (text, journey) => { expect(story(journey)).toBe(text); });
});

describe('words on the drawing', () => {
  const win = (x: number, name: string, more: Partial<Word> = {}): Word => ({ kind: 'won', x, y: 50, texts: [`${name}, won`, 'won'], line: [], ...more });
  const said = (words: Word[], more = {}) => placeWords(words, { width: 800, dotted: [], taken: [], ...more }).map(p => [p.text, p.left ? 'left' : 'right']);
  const across = (y: number) => [{ x: 0, y }, { x: 800, y }];

  it('never puts a name over the mark of another client', () => {
    expect(said([win(750, 'A rather long name'), win(540, 'Middle client'), win(430, 'First client')]))
      .toEqual([['A rather long name, won', 'left'], ['won', 'right'], ['First client, won', 'left']]);
  });
  it('stays clearly nearer its own mark than any other, when it has to stand lower', () => {
    expect(said([win(680, 'x', { texts: ['x'] }), win(576, 'Client of the left', { downs: [16] })]).at(-1)).toEqual(['Client of the left, won', 'left']);
  });
  it('keeps off its own line; where every spot crosses it the short word stands', () => {
    expect(said([win(400, 'Client', { line: [{ x: 400, y: 50 }, { x: 800, y: 50 }] })])).toEqual([['Client, won', 'left']]);
    expect(said([win(400, 'Client', { line: across(50) })])).toEqual([['won', 'right']]);
  });
  it('says "date not recorded" beside dotted lines, never across them', () => {
    const undated: Word = { kind: 'undated', x: 400, y: 50, texts: ['date not recorded', 'undated'], line: [] };
    expect(said([undated], { dotted: [across(50)] })).toEqual([['date not recorded', 'left']]);
    expect(said([undated], { dotted: [44, 50, 56].map(across) })).toEqual([]);
  });
  it('keeps off marks that have no word of their own, except its own', () => {
    expect(said([win(100, 'Quick')], { marks: [{ x: 130, y: 50 }, { x: 175, y: 50 }] })).toEqual([['Quick, won', 'left']]);
    const own = { x: 400, y: 54 };
    expect(said([win(400, 'A', { marks: [own] })], { marks: [own] })).toEqual([['A, won', 'right']]);
  });
  it('lets one bare word speak for two marks at the same spot, never a name', () => {
    const lost = (y: number): Word => ({ kind: 'lost', x: 400, y, texts: ['lost'], line: [] });
    const undated = (x: number): Word => ({ kind: 'undated', x, y: 50, texts: ['date not recorded', 'undated'], line: [] });
    const a = { x: 400, y: 50 }, b = { ...a };
    expect(said([win(400, 'A', { marks: [a] }), win(400, 'B', { marks: [b] })], { marks: [a, b] })).toEqual([['won', 'right']]);
    expect(said([lost(50), lost(54)])).toEqual([['lost', 'right']]);
    expect(said([undated(400), undated(403)])).toEqual([['date not recorded', 'left']]);
    expect(said([win(400, 'A', { texts: ['A, won'] }), win(400, 'B', { texts: ['B, won'] })])).toEqual([]);
  });
  it.each([[0, 0], [0, 4], [3, 0], [3, 4]])('lets one word speak for two finished cases %i px and %i px apart, whose dots are both drawn', (dx, dy) => {
    const a = { x: 400, y: 50 }, b = { x: 400 + dx, y: 50 + dy };
    const done = (m: { x: number; y: number }): Word => ({ kind: 'completed', ...m, texts: ['completed'], line: [], marks: [m] });
    expect(said([done(a), done(b)], { marks: [a, b] })).toEqual([['completed', 'right']]);
    // The other dot belongs to a win: "completed" is not true of it.
    expect(said([done(a), win(b.x, 'B', { y: 300, marks: [b] })], { marks: [a, b] }).map(([text]) => text)).not.toContain('completed');
    // Nor of the win of a case that was completed on another day.
    const later = { x: 600, y: 50 };
    expect(said([done(a), { ...done(later), marks: [later, b] }], { marks: [a, b, later] })).toHaveLength(1);
  });
  it('covers the dot of a silent one with the bare word only, never with a name', () => {
    const crowd = Array.from({ length: 13 }, (_, i) => { const m = { x: i ? 400 - i * 25 : 403, y: 50 }; return win(m.x, 'A', { marks: [m] }); });
    crowd[1] = win(400, 'B', { marks: [{ x: 400, y: 50 }] });
    expect(said(crowd, { marks: crowd.flatMap(w => w.marks!) })).toEqual([['won', 'right']]);
  });
  it('still keeps off the marks of those the latest speaks for', () => {
    expect(said(Array.from({ length: 13 }, (_, i) => win(770 - i * 20, 'x')))).toEqual([]);
  });
  it('lets the latest speak for all past a dozen', () => {
    expect(said(Array.from({ length: 13 }, (_, i) => win(50 + i * 50, 'x')))).toEqual([['x, won', 'right']]);
  });
});
