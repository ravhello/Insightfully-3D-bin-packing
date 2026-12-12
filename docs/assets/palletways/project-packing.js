(() => {
    'use strict';

    const size = [864, 500];
    const startAngle = 0.62;
    const finishAngle = 1.17;
    const colors = {
        A: ['#78c7a6', '#3b866d', '#2e6a56', '#a8e8ce'],
        B: ['#f0ad9a', '#a95f50', '#82493f', '#ffd4c5'],
        C: ['#b2d8ab', '#648e66', '#497455', '#d2f3c5'],
        D: ['#89b2d2', '#4b789a', '#365e7d', '#b9d8eedc'],
        E: ['#76bba6', '#3a7f75', '#28584e', '#ace2d0'],
        F: ['#dcc8a4', '#98805a', '#736144', '#fff0cb'],
    };
    const locale = globalThis.InsightfullyI18n?.locale ?? 'it-IT';
    const t = globalThis.InsightfullyI18n?.text ?? ((text, values = {}) =>
        text.replace(/\{(\w+)\}/g, (token, key) => values[key] ?? token));
    const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
    const percent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 });
    const orientationAxes = [
        ['width', 'height', 'depth'], ['height', 'width', 'depth'], ['height', 'depth', 'width'],
        ['depth', 'height', 'width'], ['depth', 'width', 'height'], ['width', 'depth', 'height'],
    ];
    const boxSeat = .92;
    const rejectedAt = .75;
    const rejectedApproachDuration = 1425;
    const weightWarningDuration = 2800;
    const voidWarningDuration = 2200;
    const voidFillDuration = 1650;
    const rejectedGap = 6;
    // Inverse orientations of the engine's six WHD permutations.
    const orientFromPlacement = [
        null, [[0, 0, 1], Math.PI / 2], [[1, 1, 1], 2 * Math.PI / 3],
        [[0, 1, 0], Math.PI / 2], [[1, 1, 1], -2 * Math.PI / 3], [[1, 0, 0], Math.PI / 2],
    ];
    const truckSeat = .75;
    const boxFinishDuration = 1750;
    const compareDuration = 4300;
    const compareRevealDuration = 1250;
    const truckLead = 5580;
    const truckFinishDuration = 2700;
    const boxTransitionDelay = 3000;
    const meters = new Intl.NumberFormat(locale, {minimumFractionDigits: 2, maximumFractionDigits: 2});
    const ease = (n) => 1 - (1 - n) ** 3;
    const unit = (n) => Math.min(1, Math.max(0, n));
    const decimal = (n) => n.toFixed(1);
    const getPlaced = (fixture, index, steps) => {
        const ids = steps.slice(0, index + 1).map((step) => step.placed);
        return fixture.items.filter((item) => ids.includes(item.id));
    };

    function truckProgress(time) {
        // Give the long reversing movement almost as much time as the inward drive.
        if (time <= .62) return time * .75 / .62;
        if (time <= .70) return .75 + (time - .62) * .09 / .08;
        if (time <= .94) return .84 + (time - .70) * .09 / .24;
        return .93 + (time - .94) * .07 / .06;
    }

    function boxTimeline(fixture) {
        const steps = [{
            at: 0, title: 'Colli pronti al prelievo', stage: 'Inizio', status: 'ready',
            brief: 'Il robot preleva i colli nell’ordine del piano. La mappa del peso si aggiorna a ogni posa.',
        }];
        let at = 1150;
        for (const item of fixture.items) {
            const proposal = fixture.rejected;
            const fromRejected = proposal?.id === item.id && steps.some(step => step.placed === proposal.support);
            if (fromRejected) {
                const motion = rejectedApproachDuration + weightWarningDuration;
                steps.push({
                    at, motion, title: 'Appoggio respinto', stage: 'Vincolo di carico', status: 'rejected',
                    brief: 'Il collo {id} pesa {weight} kg. L’appoggio {base} ne può sostenere {capacity}.',
                    values: {id: item.id, base: proposal.support, weight: proposal.weight, capacity: proposal.capacity},
                });
                at += motion;
            }
            const base = item.support && fixture.items.find(entry => entry.id === item.support);
            const motion = fromRejected ? 1510 : item.rotation || base ? 1680 : 1390;
            steps.push({
                at, motion, fromRejected, title: fromRejected ? 'Posizione alternativa per il collo {id}' : 'Posa del collo {id}',
                stage: base ? 'Carico compatibile' : 'Sul fondo del vano',
                status: 'valid', placed: item.id, values: {id: item.id, base: item.support, weight: item.weight, capacity: base?.capacity},
                brief: fromRejected ? 'Il robot tiene il collo {id} in presa, lo sposta di lato e lo posa sul fondo, accanto alla base.' :
                    base ? 'Il collo {id} pesa {weight} kg e poggia su {base}, che può sostenere {capacity} kg.' :
                    item.rotation ? 'Il robot orienta il collo {id} secondo la rotazione trovata dal motore, poi lo posa.' :
                    'Il collo {id} trova posto sul fondo. Il robot lascia libero lo spazio per il passaggio successivo.',
            });
            at += motion + 110;
        }
        steps.push({
            at, motion: voidWarningDuration, title: 'Spazio da riempire', stage: 'Protezione del carico', status: 'valid',
            brief: 'I colli possono muoversi in questo spazio.', voidPhase: 'warn',
        }, {
            at: at + voidWarningDuration, motion: voidFillDuration, title: 'Carta di riempimento',
            stage: 'Protezione del carico', status: 'valid', voidPhase: 'fill',
            brief: 'La carta occupa il vano libero e limita il movimento dei colli.',
        });
        steps.push({
            at: at + voidWarningDuration + voidFillDuration, title: 'Piano di carico verificato',
            stage: 'Esito della simulazione', status: 'valid', voidPhase: 'complete',
            brief: 'I {total} colli totalizzano {mass} kg. Esplora la sequenza e il peso per zona.',
            values: {total: fixture.items.length, mass: fixture.items.at(-1)?.totalWeight ?? 0},
        });
        return steps;
    }

    function cartonMassPlan(fixture, placed) {
        const [width, , depth] = fixture.bin.size;
        const scale = Math.min(148 / width, 108 / depth);
        const left = (180 - width * scale) / 2;
        const top = 14;
        const x = (cm) => decimal(left + cm * scale);
        const z = (cm) => decimal(top + cm * scale);
        const line = (kind, fromX, fromZ, toX, toZ) =>
            `<line class="${kind}" x1="${x(fromX)}" y1="${z(fromZ)}" x2="${x(toX)}" y2="${z(toZ)}"/>`;
        const boundary = `<rect class="pk-carton-boundary" x="${x(0)}" y="${z(0)}" width="${decimal(width * scale)}" height="${decimal(depth * scale)}" rx="4"/>`;
        const axes = line('pk-carton-axis', width / 2, 0, width / 2, depth) +
            line('pk-carton-axis', 0, depth / 2, width, depth / 2);
        // Show the total mass above each footprint, including any higher colli on its support chain.
        const floorCells = new Map();
        const supportRoots = new Map();
        for (const item of placed) {
            const root = supportRoots.get(item.support) ?? item.id;
            supportRoots.set(item.id, root);
            if (!floorCells.has(root)) floorCells.set(root, {item, mass: 0, ids: []});
            const cell = floorCells.get(root);
            cell.mass += item.weight;
            cell.ids.push(item.id);
        }
        const cells = [...floorCells.values()].map(({item, ids, mass}) => {
            const [px, , pz] = item.position;
            const [w, , d] = item.size;
            const midX = x(px + w / 2);
            const palette = colors[item.id] ?? colors.A;
            return `<g data-pk-carton-cell="${item.id}">
                <rect class="pk-carton-footprint" x="${decimal(left + px * scale + 1)}" y="${decimal(top + pz * scale + 1)}"
                    width="${decimal(w * scale - 2)}" height="${decimal(d * scale - 2)}" rx="3"
                    fill="${palette[1]}" stroke="${palette[0]}"/>
                <text class="pk-carton-map-id" x="${midX}" y="${z(pz + d * .28)}">${ids.join('+')}</text>
                <text class="pk-carton-map-kg" x="${midX}" y="${z(pz + d * .72)}">${number.format(mass)} kg</text>
            </g>`;
        }).join('');
        const center = placed.at(-1)?.centerOfMass;
        const centreMarkup = center ? (() => {
            const [cx, , cz] = center;
            return `${line('pk-carton-crosshair', cx, 0, cx, depth)}${line('pk-carton-crosshair', 0, cz, width, cz)}
                <circle class="pk-carton-centre" cx="${x(cx)}" cy="${z(cz)}" r="4.2" data-pk-carton-centre/>`;
        })() : '';
        return `${boundary}${cells}${axes}${centreMarkup}
            <text class="pk-carton-map-axis-label" x="${x(width + 8)}" y="${z(depth + 2)}">X</text>
            <text class="pk-carton-map-axis-label" x="${x(0)}" y="${z(depth + 13)}">Z</text>`;
    }

    function truckTimeline(fixture, race = null) {
        const {baseline, compact} = fixture.comparison;
        const center = fixture.bin.size[0] / 2;
        const optimization = fixture.optimization;
        const values = {total: fixture.items.length, outside: baseline.unplaced.length,
            floor: compact.floorPositions.length, stacked: compact.stacked,
            trials: optimization?.rowOrdersTried,
            original: number.format(Math.abs((optimization?.referenceLateralCenter ?? center) - center)),
            balanced: number.format(Math.abs((optimization?.selectedLateralCenter ?? center) - center))};
        let at = truckLead;
        let firstStack = true;
        const moves = fixture.items.map((item, index) => {
            const scheduled = race?.optimized[index];
            if (scheduled) at = truckLead + scheduled.at;
            const upper = item.level === 2;
            const emphasis = index < 2 ? 570 : upper && firstStack ? 810 : 0;
            if (upper) firstStack = false;
            const travel = fixture.bin.size[2] - item.position[2];
            const motion = scheduled?.duration ?? Math.round(940 + travel * .43 + (upper ? 250 : 0) + emphasis);
            const base = upper ? fixture.items.find((parcel) => parcel.id === item.support) : null;
            const step = {
                at, motion, placed: item.id, row: item.row, level: item.level, status: 'valid',
                stage: upper ? 'Secondo livello' : 'Carico sul pianale',
                title: upper ? 'Fila {row} · {id} sopra {base}' : 'Fila {row} · Pallet {id}',
                brief: upper ? '{id} pesa {weight} kg. La base {base} ne può sostenere {capacity}; la pila arriva a {height} m.' :
                    item.rotation ? 'Il pallet è orientato in banchina per entrare nella sua corsia, poi viene portato fino alla fila {row}.' :
                        'Il muletto posa il pallet nella fila {row} e torna in retromarcia lungo la corsia ancora libera.',
                values: {...values, id: item.id, row: item.row, base: item.support, weight: item.weight,
                    capacity: base?.capacity, height: meters.format((item.position[1] + item.size[1]) / 100)},
            };
            at += motion + (scheduled ? 0 : emphasis ? 180 : 40);
            return step;
        });
        if (race) at = Math.max(at, truckLead + race.completion);
        return [
            {
                at: 0, stage: 'Confronto dei piani', title: 'Due livelli per far entrare tutto', status: 'compare',
                brief: 'Nel piano a un livello, {outside} pallet restano in banchina. Il piano su due livelli li carica tutti.',
                values,
            },
            {
                at: compareDuration, stage: 'Carico dalla banchina', title: 'Si parte dalla parete anteriore', status: 'ready',
                brief: 'I pallet sono pronti in banchina. Un muletto carica dal fondo, l’altro prepara il prossimo pallet in una corsia separata.',
                values,
            },
            ...moves,
            {
                at, stage: 'Piano completato', title: 'Tutti i {total} pallet a bordo', status: 'valid',
                brief: optimization ?
                    'Tra {trials} ordini di corsia provati, il piano riduce lo scarto laterale da {original} a {balanced} cm.' :
                    '{floor} pallet sul pianale e {stacked} al secondo livello. Il piano rispetta ingombri, appoggi e portata delle basi.',
                values,
            },
        ];
    }

    const cartonVoidCache = new WeakMap();

    function cartonPockets(fixture) {
        const previous = cartonVoidCache.get(fixture);
        if (previous) return previous;
        const [width, , depth] = fixture.bin.size;
        const limits = fixture.items.map(({position: [x, , z], size: [w, , d]}) =>
            ({x, z, right: x + w, rear: z + d}));
        const xEdges = [...new Set([0, width, ...limits.flatMap(box => [box.x, box.right])])].sort((a, b) => a - b);
        const zEdges = [...new Set([0, depth, ...limits.flatMap(box => [box.z, box.rear])])].sort((a, b) => a - b);
        const overlaps = (a, b) => a.x < b.right && a.right > b.x && a.z < b.rear && a.rear > b.z;
        const candidates = [];
        for (const [i, x] of xEdges.entries()) {
            for (const right of xEdges.slice(i + 1)) {
                if (right - x < 14) continue;
                for (const [j, z] of zEdges.entries()) {
                    for (const rear of zEdges.slice(j + 1)) {
                        if (rear - z < 22) continue;
                        const pocket = {x, right, z, rear, area: (right - x) * (rear - z)};
                        if (!limits.some(box => overlaps(pocket, box))) candidates.push(pocket);
                    }
                }
            }
        }
        candidates.sort((a, b) => b.area - a.area);
        const biggest = candidates[0];
        const pockets = biggest
            ? [biggest, candidates.find(candidate => !overlaps(candidate, biggest))].filter(Boolean) : [];
        cartonVoidCache.set(fixture, pockets);
        return pockets;
    }

    function cartonContourArea(polygon) {
        return polygon.reduce((sum, [x, y], index) => {
            const [a, b] = polygon[(index + 1) % polygon.length];
            return sum + x * b - y * a;
        }, 0) / 2;
    }

    function cartonFaceDepth(points, [x, y]) {
        const [[ax, ay, az], [bx, by, bz], [cx, cy, cz]] = points;
        const ux = bx - ax;
        const uy = by - ay;
        const vx = cx - ax;
        const vy = cy - ay;
        const area = ux * vy - uy * vx;
        if (Math.abs(area) < .001) return az;
        const r = ((x - ax) * vy - (y - ay) * vx) / area;
        const s = ((y - ay) * ux - (x - ax) * uy) / area;
        return az + r * (bz - az) + s * (cz - az);
    }

    function cartonIntersection(subject, clip) {
        const side = Math.sign(cartonContourArea(clip));
        let overlap = subject;
        for (const [index, [x, y]] of clip.entries()) {
            if (!overlap.length) break;
            const [bx, by] = clip[(index + 1) % clip.length];
            const signed = ([px, py]) => side * ((bx - x) * (py - y) - (by - y) * (px - x));
            const input = overlap;
            overlap = [];
            for (const [index, point] of input.entries()) {
                const before = input.at(index - 1);
                const start = signed(before);
                const end = signed(point);
                if ((start >= 0) !== (end >= 0)) {
                    const amount = start / (start - end);
                    overlap.push([before[0] + (point[0] - before[0]) * amount,
                        before[1] + (point[1] - before[1]) * amount]);
                }
                if (end >= 0) overlap.push(point);
            }
        }
        return overlap;
    }

    function paintCartonFaces(faces) {
        // Sorting by average depth alone lets a long wall cover a parcel that
        // is actually in front of it. Compare depths where they overlap.
        const queue = [...faces].sort((a, b) => a.depth - b.depth).map(face => ({
            ...face, prior: new Set(), after: [], area: Math.abs(cartonContourArea(face.points)),
            bounds: [0, 1].map(axis => {
                const values = face.points.map(point => point[axis]);
                return [Math.min(...values), Math.max(...values)];
            }),
        }));
        for (const [index, a] of queue.entries()) {
            if (a.area < .1) continue;
            for (const b of queue.slice(index + 1)) {
                if (b.area < .1 || a.bounds.some(([low, high], axis) =>
                    high <= b.bounds[axis][0] || low >= b.bounds[axis][1])) continue;
                const overlap = cartonIntersection(a.points, b.points);
                if (overlap.length < 3 || Math.abs(cartonContourArea(overlap)) < .1) continue;
                const center = [0, 1].map(axis =>
                    overlap.reduce((sum, point) => sum + point[axis], 0) / overlap.length);
                const delta = cartonFaceDepth(a.points, center) - cartonFaceDepth(b.points, center);
                if (Math.abs(delta) < .025) continue;
                const [far, near] = delta < 0 ? [a, b] : [b, a];
                near.prior.add(far);
                far.after.push(near);
            }
        }
        let markup = '';
        while (queue.length) {
            const ready = queue.findIndex(face => !face.prior.size);
            // Coplanar seams can form a cycle in projection. Retain the
            // deterministic mean-depth order when the constraints tie.
            const [face] = queue.splice(Math.max(0, ready), 1);
            markup += face.markup;
            for (const near of face.after) near.prior.delete(face);
        }
        return markup;
    }

    function cartonPaperFold(center, width, depth, height, sheet, addSurface, line) {
        const [cx, cy, cz] = center;
        const rim = [[-.41, -.27], [-.46, .06], [-.23, .43], [.14, .46], [.47, .24],
            [.42, -.19], [.12, -.46], [-.19, -.39]];
        const wrinkle = [.53, .81, .39, .73, .52, .87, .43, .66];
        const bottom = rim.map(([x, z], i) => [cx + x * width * .81,
            cy + height * (i % 3) * .035, cz + z * depth * .81]);
        const edge = rim.map(([x, z], i) => [cx + x * width,
            cy + height * wrinkle[(i + sheet) % wrinkle.length], cz + z * depth]);
        const folds = [
            [cx - width * .16, cy + height * .92, cz - depth * .09],
            [cx + width * .05, cy + height * .63, cz + depth * .02],
            [cx + width * .22, cy + height * .94, cz + depth * .08],
        ];
        const tones = ['#d3a571', '#f4d0a2', '#b38455', '#deb586', '#aa794e', '#e9c597', '#c69361'];
        const border = 'stroke="#704a34" stroke-opacity=".67" stroke-width=".75"';
        const crease = 'stroke="#fff0cf" stroke-opacity=".54" stroke-width=".7"';
        const triangular = (points, index, bent = false) => addSurface(points,
            'fill="' + tones[(index + sheet * 2) % tones.length] + '" ' + border,
            bent ? line(points[0], points[1], crease) : '');
        for (const [i, point] of edge.entries()) {
            const j = (i + 1) % edge.length;
            triangular([bottom[i], bottom[j], point], i + 2);
            triangular([bottom[j], edge[j], point], i + 5);
            const leftFold = folds[i < 3 ? 0 : i < 6 ? 2 : 1];
            const rightFold = folds[j < 3 ? 0 : j < 6 ? 2 : 1];
            triangular([point, edge[j], leftFold], i, i % 2 === 0);
            if (leftFold !== rightFold) triangular([edge[j], rightFold, leftFold], i + 3, true);
        }
        triangular(folds, sheet + 1, true);
    }


    function stageMarkup(fixture, placed, viewAngle, selected, motion = {}) {
        const [width, height, depth] = fixture.bin.size;
        const sin = Math.sin(viewAngle);
        const cos = Math.cos(viewAngle);
        const tilt = 0.48;
        const lift = 0.88;
        const feedHeight = 16;
        const feedX = width + 62;
        const feedZ = depth * .29;
        const raw = ([x, y, z]) => {
            const centeredX = x - width / 2;
            const centeredZ = z - depth / 2;
            const turned = centeredX * sin + centeredZ * cos;
            return [centeredX * cos - centeredZ * sin, turned * tilt - y * lift, turned * lift + y * tilt];
        };
        // Fit the static stage plus the highest transport position once for
        // this camera angle, never to the currently moving parcel.
        const envelope = [
            ...[-22, width + 22].flatMap(x => [-22, depth + 22].flatMap(z =>
                [[x, -4, z], [x, height + 8, z]])),
            ...[width + 20, width + 105].flatMap(x =>
                [-16, depth * .69].map(z => [x, 0, z])),
            ...fixture.items.flatMap(({position: [x, , z], size: [w, h, d], rotation}) => {
                const radius = Math.hypot(w, h, d) / 2;
                const fly = height + radius + 9 + (rotation ? radius : h / 2);
                return [[feedX, feedZ], [x + w / 2, z + d / 2]].flatMap(([cx, cz]) =>
                    [-radius, radius].flatMap(dx => [-radius, radius].map(dz => [cx + dx, fly, cz + dz])));
            }),
        ].map(raw);
        const limits = [0, 1].map(axis => {
            const values = envelope.map(point => point[axis]);
            return [Math.min(...values), Math.max(...values)];
        });
        const scale = Math.min(2.13, 814 / (limits[0][1] - limits[0][0]), 442 / (limits[1][1] - limits[1][0]));
        const centerX = Math.min(839 - limits[0][1] * scale, Math.max(432, 25 - limits[0][0] * scale));
        const centerY = Math.min(475 - limits[1][1] * scale, Math.max(367, 33 - limits[1][0] * scale));
        const project = point => {
            const [x, y, depth] = raw(point);
            return [centerX + x * scale, centerY + y * scale, depth];
        };
        const points = (coords) => coords.map(project).map(([x, y]) => `${decimal(x)},${decimal(y)}`).join(' ');
        const poly = (coords, attrs) => `<polygon points="${points(coords)}" ${attrs}/>`;
        const line = (a, b, attrs = '') => {
            const [x1, y1] = project(a);
            const [x2, y2] = project(b);
            return `<line x1="${decimal(x1)}" y1="${decimal(y1)}" x2="${decimal(x2)}" y2="${decimal(y2)}" ${attrs}/>`;
        };
        const faces = [];
        const surface = (coords, attrs, detail = '', group = '') => {
            const projected = coords.map(project);
            const depth = projected.reduce((sum, point) => sum + point[2], 0) / projected.length;
            const shape = poly(coords, attrs) + detail;
            faces.push({points: projected, depth, markup: group ? '<g ' + group + '>' + shape + '</g>' : shape});
        };
        const level = (y) => [[0, y, 0], [width, y, 0], [width, y, depth], [0, y, depth]];
        const bottom = level(0);
        const boxPlane = (y) => [[width + 20, y, -16], [width + 105, y, -16],
            [width + 105, y, depth * .69], [width + 20, y, depth * .69]];
        const deck = boxPlane(feedHeight);
        const base = boxPlane(0);
        const rail = 'fill="#685c56" stroke="#ad9990" stroke-width="1.1"';
        const metal = 'stroke="#e1c4af" stroke-opacity=".46" stroke-width="2.1"';
        let belts = '';
        for (let z = -13; z < depth * .69; z += 5) {
            belts += line([width + 21, feedHeight + .1, z], [width + 104, feedHeight + .1, z], metal);
        }
        const [fromX, toX] = sin >= 0 ? [1, 2] : [0, 3];
        const [fromZ, toZ] = cos >= 0 ? [2, 3] : [0, 1];
        surface([base[fromX], base[toX], deck[toX], deck[fromX]], rail, '', 'data-pk-tray="side"');
        surface([base[fromZ], base[toZ], deck[toZ], deck[fromZ]], rail, '', 'data-pk-tray="end"');
        surface(deck, 'fill="#403736" stroke="#e0b492" stroke-width="1.5"', belts, 'data-pk-tray="deck"');
        const side = (x, y = 0, h = height, z = 0, end = depth) =>
            [[x, y, z], [x, y, end], [x, h, end], [x, h, z]];
        const nearSide = sin >= 0 ? width : 0;
        const farSide = width - nearSide;
        const nearEnd = cos >= 0 ? depth : 0;
        const farEnd = depth - nearEnd;
        const rear = (y, z) => [[0, y, z], [width, y, z]];
        const cut = 16;
        const kraftEdge = 'stroke="#efbe89" stroke-width="1.45"';
        const crease = 'stroke="#ffe3ad" stroke-opacity=".49" stroke-width="1.2"';
        const rim = (a, b) => line(a, b, 'stroke="#6f452d" stroke-width="4"') +
            line(a, b, 'stroke="#ffd197" stroke-width="2.15" stroke-dasharray="1.3 2.55"');
        const outsideSide = farSide === 0 ? -22 : width + 22;
        const outsideEnd = farEnd === 0 ? -22 : depth + 22;
        const front = (y, z) => [...rear(-4, z), ...rear(y, z).reverse()];
        const defs = `<defs>
            <linearGradient id="pk-kraft-floor" x2="0" y2="1"><stop stop-color="#b07f53"/><stop offset="1" stop-color="#745034"/></linearGradient>
            <pattern id="pk-carton-deck" width="31" height="31" patternUnits="userSpaceOnUse"><path d="M31 0H0V31" fill="none" stroke="#f4cba7" stroke-opacity=".065"/></pattern>
            <linearGradient id="pk-kraft-wall" x2="0" y2="1"><stop stop-color="#d8a775"/><stop offset="1" stop-color="#805437"/></linearGradient>
            <linearGradient id="pk-kraft-flap" x2="1" y2="1"><stop stop-color="#e0b07b"/><stop offset="1" stop-color="#a4724a"/></linearGradient>
            <pattern id="pk-carton-warning" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(35)"><path d="M0 0v8" stroke="#ffd088" stroke-width="2.6" stroke-opacity=".7"/></pattern>
        </defs>`;
        surface(bottom, `fill="url(#pk-kraft-floor)" ${kraftEdge}`,
            line([width / 2, .15, 0], [width / 2, .15, depth], crease), 'data-pk-carton-face="floor"');
        surface(side(farSide, -4), `fill="url(#pk-kraft-wall)" ${kraftEdge}`,
            rim([farSide, height, 0], [farSide, height, depth]) +
            line([farSide, height * .58, 0], [farSide, height * .58, depth], crease), 'data-pk-carton-face="far-side"');
        surface(front(height, farEnd), `fill="#a16d49" ${kraftEdge}`,
            rim([0, height, farEnd], [width, height, farEnd]), 'data-pk-carton-face="far-end"');
        surface([[farSide, height, 0], [farSide, height, depth], [outsideSide, height + 8, depth - 3], [outsideSide, height + 8, 3]],
            `fill="url(#pk-kraft-flap)" ${kraftEdge}`);
        surface([...rear(height, farEnd), ...rear(height + 8, outsideEnd).reverse()], `fill="#ca9765" ${kraftEdge}`);
        surface(side(nearSide, -4, cut), `fill="#a66c47" ${kraftEdge}`,
            rim([nearSide, cut, 0], [nearSide, cut, depth]), 'data-pk-carton-face="near-side"');
        surface(front(cut, nearEnd), `fill="#bf8655" ${kraftEdge}`,
            rim([0, cut, nearEnd], [width, cut, nearEnd]), 'data-pk-carton-face="near-end"');
        const extent = poly(level(height), 'fill="none" stroke="#ffe0a6" stroke-opacity=".33" stroke-dasharray="5 6"') +
            line([nearSide, cut, nearEnd], [nearSide, height, nearEnd],
                'stroke="#ffe0a6" stroke-opacity=".36" stroke-dasharray="5 6"');

        let gripper = '';
        let route = '';
        const parcels = [...placed];
        const waiting = fixture.items[placed.length];
        if (waiting && !motion.item && !motion.rejected) parcels.push({...waiting, waiting: true});
        const proposal = fixture.rejected;
        const showRejection = Boolean(motion.rejected && motion.rejected.progress >= rejectedAt);
        if (motion.rejected) {
            const carried = fixture.items.find(item => item.id === proposal.id);
            parcels.push({...carried, position: proposal.position, size: proposal.size, rejected: true});
        }
        for (const item of parcels) {
            const isRejected = item.rejected === true;
            const move = isRejected ? motion.rejected : item.id === motion.item ? motion : null;
            const redirect = move?.fromRejected;
            const progress = item.waiting ? 0 : move ? unit(move.progress) : 1;
            const smooth = (fraction) => fraction * fraction * (3 - 2 * fraction);
            const phase = (from, to) => smooth(unit((progress - from) / (to - from)));
            const travel = redirect ? phase(.04, .60) : phase(.38, isRejected ? .55 : .60);
            const lowering = isRejected ? phase(.55, rejectedAt) : phase(.60, boxSeat);
            const orientation = orientFromPlacement[item.rotation];
            const spin = orientation && !redirect ? orientation[1] * (1 - phase(.28, .38)) : 0;
            const candidateGap = isRejected ? rejectedGap : 0;
            const [x, y, z] = item.position;
            const [w, h, d] = item.size;
            const originX = x + w / 2;
            const originZ = z + d / 2;
            const originY = y + h / 2;
            const fromHeight = feedHeight + (item.originalSize ?? item.size)[1] / 2;
            const transitHeight = height + Math.hypot(w, h, d) / 2 + 9;
            const [startX, holdY, startZ] = redirect ? [
                proposal.position[0] + proposal.size[0] / 2,
                proposal.position[1] + proposal.size[1] / 2 + rejectedGap,
                proposal.position[2] + proposal.size[2] / 2,
            ] : [feedX, transitHeight, feedZ];
            // Reuse the rejected pose; the parcel remains above the support
            // until its full footprint has cleared it sideways.
            const airborne = redirect ? holdY : fromHeight + (transitHeight - fromHeight) * phase(.10, .28);
            const centerY = airborne + (originY + candidateGap - airborne) * lowering;
            const dx = (startX - originX) * (1 - travel);
            const dz = (startZ - originZ) * (1 - travel);
            const rotate = (coords) => {
                if (!spin) return coords;
                const length = Math.hypot(...orientation[0]);
                const [a, b, c] = orientation[0].map(value => value / length);
                const [x, y, z] = coords;
                const c0 = Math.cos(spin);
                const s0 = Math.sin(spin);
                const along = (a * x + b * y + c * z) * (1 - c0);
                return [
                    x * c0 + (b * z - c * y) * s0 + a * along,
                    y * c0 + (c * x - a * z) * s0 + b * along,
                    z * c0 + (a * y - b * x) * s0 + c * along,
                ];
            };
            const adjust = ([px, py, pz]) => {
                const [rx, ry, rz] = rotate([px - originX, py - originY, pz - originZ]);
                return [originX + rx + dx, centerY + ry, originZ + rz + dz];
            };
            const visible = (normal) => {
                const [nx, ny, nz] = rotate(normal);
                return (nx * sin + nz * cos) * lift + ny * tilt > 0;
            };
            const box = [
                [x, y, z], [x + w, y, z], [x + w, y, z + d], [x, y, z + d],
                [x, y + h, z], [x + w, y + h, z], [x + w, y + h, z + d], [x, y + h, z + d],
            ].map(adjust);
            const [top, right, left, edge] = colors[item.id];
            const active = selected === item.id || isRejected || (redirect && progress < 1);
            const emphasizedSupport = showRejection && item.id === proposal.support;
            const stroke = active ? '#fff5eb' : emphasizedSupport ? '#ffd59b' : edge;
            const face = (indices, paint, detail = '') => {
                const corners = indices.map((k) => box[k]);
                surface(corners, `fill="${paint}" stroke="${stroke}" stroke-opacity="${active || emphasizedSupport ? '.97' : '.7'}" stroke-width="${active || emphasizedSupport ? '2' : '1.1'}"`,
                    detail, `data-pk-item="${item.id}"`);
            };
            const xFace = visible([1, 0, 0]) ? [1, 2, 6, 5] : [0, 3, 7, 4];
            const zFace = visible([0, 0, 1]) ? [3, 2, 6, 7] : [0, 1, 5, 4];
            const caption = (indices, captionText) => {
                const projected = indices.map((k) => project(box[k]));
                const [sx, sy] = [0, 1].map((axis) => projected.reduce((sum, p) => sum + p[axis], 0) / projected.length);
                const labelWidth = 12 + captionText.length * 5.3;
                return `<rect x="${decimal(sx - labelWidth / 2)}" y="${decimal(sy - 10)}" width="${decimal(labelWidth)}" height="20" rx="5" fill="#38231f" fill-opacity=".92"/>
                    <text x="${decimal(sx)}" y="${decimal(sy + 3.8)}" fill="${emphasizedSupport ? '#ffd59b' : '#fff5eb'}" text-anchor="middle" font-size="11" font-weight="800">${captionText}</text>`;
            };
            const captionText = emphasizedSupport ? `${item.id} · ≤ ${item.capacity} kg` : active ? `${item.id} · ${item.weight} kg` : '';
            const textOnX = h > 18 && Math.abs(sin) > Math.abs(cos);
            const pleat = (indices) => {
                const a = box[indices[0]], b = box[indices[1]], c = box[indices[2]], d = box[indices[3]];
                const interpolate = (p, q, amount) => p.map((value, i) => value * (1 - amount) + q[i] * amount);
                return [0.09, 0.14].map((amount) =>
                    line(interpolate(d, a, amount), interpolate(c, b, amount),
                        'stroke="#fff0d6" stroke-opacity=".22" stroke-width=".7"')
                ).join('');
            };
            const wallX = captionText && textOnX ? caption(xFace, captionText) : '';
            const wallZ = captionText && !textOnX ? caption(zFace, captionText) : '';
            face(xFace, right, pleat(xFace) + wallX);
            face(zFace, left, pleat(zFace) + wallZ);

            const [labelX, labelY] = project(adjust([x + w * 0.50, y + h, z + d * 0.50]));
            const seamStart = adjust([x + w / 2, y + h + 0.06, z]);
            const seamEnd = adjust([x + w / 2, y + h + 0.06, z + d]);
            const groupLabel = item.id;
            const tape = line(seamStart, seamEnd, 'stroke="#654532" stroke-opacity=".51" stroke-width="8"') +
                line(seamStart, seamEnd, 'stroke="#fff1d2" stroke-opacity=".46" stroke-width="5"');
            const label = `<rect x="${decimal(labelX - 11)}" y="${decimal(labelY - 11)}" width="22" height="22" rx="6" fill="#35221e"/>
                <text x="${decimal(labelX)}" y="${decimal(labelY + 4.5)}" fill="#fff1e7" text-anchor="middle" font-size="13" font-weight="800">${groupLabel}</text>`;
            if (visible([0, 1, 0])) face([4, 5, 6, 7], top, `${tape}${label}`);
            else face([0, 1, 2, 3], top);
            if (move && (progress < 1 || isRejected)) {
                const top = Math.max(...box.map(point => point[1]));
                const [px, py] = project([originX + dx, top, originZ + dz]);
                const clampY = py - 7 * scale;
                const trackHeight = redirect ? holdY + h / 2 + 9 : transitHeight;
                const depart = project([startX, trackHeight, startZ]);
                const above = project([originX, trackHeight, originZ]);
                const destination = project([originX, y + h + candidateGap + 9, originZ]);
                if (!isRejected && (redirect || progress >= .38) && progress < boxSeat) {
                    const guideY = y + .35;
                    surface([[x, guideY, z], [x + w, guideY, z],
                        [x + w, guideY, z + d], [x, guideY, z + d]],
                        'fill="#b9f4d0" fill-opacity=".12" stroke="#b9f4d0" stroke-width="2.1" stroke-dasharray="4 4"');
                }
                const track = [depart, above, destination].map(([x, y]) => `${decimal(x)},${decimal(y)}`).join(' ');
                if (!showRejection) {
                    const routeColor = redirect ? '#b9f4d0' : '#ffe0a6';
                    route = `<polyline data-pk-route="" points="${track}" fill="none" stroke="${routeColor}" stroke-opacity=".79" stroke-width="1.8"
                        stroke-dasharray="4 5" stroke-dashoffset="${decimal(9 * (1 - progress))}"/>`;
                }
                // A rejected placement never releases the gripper.
                const risingHead = clampY - (isRejected ? 0 : 43 * phase(boxSeat, 1));
                const grip = `<g data-pk-gripper="" transform="translate(${decimal(px)} ${decimal(risingHead)})" font-family="system-ui,sans-serif">
                    <path d="M0-102v71M-5-7V-32m10 25v-25M-11-29h22" fill="none" stroke="#768282" stroke-width="3.5"/>
                    <path d="M-17-31h34v-13h-34z" fill="#454f56" stroke="#94a5a8" stroke-width="1.4"/>
                    <circle cx="0" cy="-38" r="2" fill="#ffe2a8"/>
                    <rect x="-18" y="-8" width="36" height="13" rx="3" fill="#d2a15d" stroke="#ffe2a8" stroke-width="1.5"/>
                    <path d="M-12 5v8l4 4m20-12v8l-4 4" fill="none" stroke="#c7d9d4" stroke-width="3" stroke-linecap="round"/>
                    <circle cx="0" cy="-1.5" r="2.1" fill="#b4f2dc"/>
                </g>`;
                gripper = grip;
            }
        }

        if (showRejection) {
            const [x, y, z] = proposal.position;
            const [w, , d] = proposal.size;
            surface([[x, y + .4, z], [x + w, y + .4, z], [x + w, y + .4, z + d], [x, y + .4, z + d]],
                'fill="url(#pk-carton-warning)" stroke="#ffd19f" stroke-width="2.4" stroke-dasharray="4 4"',
                '', 'data-pk-rejected-support=""');
        }
        if (motion.voidPhase && placed.length === fixture.items.length) {
            cartonPockets(fixture).forEach(({x, right, z, rear}, index) => {
                const w = right - x;
                const d = rear - z;
                if (motion.voidPhase === 'warn') {
                    const inset = 1.4;
                    const marker = `data-pk-void-slot="${index + 1}" data-pk-slot-bounds="${x},${z},${right},${rear}"`;
                    const outline = [[x + inset, .8, z + inset], [right - inset, .8, z + inset],
                        [right - inset, .8, rear - inset], [x + inset, .8, rear - inset]];
                    surface(outline, 'fill="#ffba58" fill-opacity=".32" stroke="#ffe2a6" stroke-width="2.1" stroke-dasharray="5 4"',
                        poly(outline, 'fill="url(#pk-carton-warning)" opacity=".73"'), marker);
                    for (const [px, , pz] of outline) {
                        route += line([px, .8, pz], [px, 12, pz], 'stroke="#ffcf85" stroke-opacity=".88" stroke-width="1.65"');
                    }
                    return;
                }
                const pieceCount = d > 45 && w > 26 ? 2 : 1;
                for (let piece = 0; piece < pieceCount; piece++) {
                    const start = index * .26 + piece * .16;
                    const drop = motion.voidPhase === 'complete' ? 1 :
                        unit(((motion.voidProgress ?? 0) - start) / .56);
                    if (!drop) continue;
                    const settle = 1 - (1 - drop) ** 3;
                    const fitX = w * .84;
                    const fitZ = d / pieceCount * .84;
                    const fillHeight = Math.min(27, Math.max(fitX, fitZ) * .61);
                    const cx = x + w / 2;
                    const cz = z + d * (piece + .5) / pieceCount;
                    const cy = .35 + (height + 19) * (1 - settle);
                    const sheet = index * 2 + piece;
                    const tag = `data-pk-kraft-padding="${index + 1}-${piece + 1}"`;
                    cartonPaperFold([cx, cy, cz], fitX, fitZ, fillHeight, sheet,
                        (coords, attrs, detail) => surface(coords, attrs, detail, tag), line);
                    if (drop < .91) {
                        route += line([cx, 1.2, cz], [cx, cy, cz],
                            'stroke="#f1c99a" stroke-opacity=".53" stroke-width="1.45" stroke-dasharray="5 5"');
                    }
                }
            });
        }
        const sortedFaces = paintCartonFaces(faces);

        const axisOrigin = [width + 8, 0, depth + 12];
        const intervals = [[width + 25, 0, depth + 12], [width + 8, 16, depth + 12], [width + 8, 0, depth + 29]];
        let axes = '';
        for (const [index, endpoint] of intervals.entries()) {
            axes += line(axisOrigin, endpoint, `stroke="${['#debe85', '#bcdfba', '#87b9cc'][index]}" stroke-width="1.4"`);
            const [x, y] = project(endpoint);
            axes += `<text x="${decimal(x + 4)}" y="${decimal(y + 1)}" font-size="9" fill="#f3d9cd">${['X', 'Y', 'Z'][index]}</text>`;
        }
        return `<g font-family="Manrope, system-ui, sans-serif" stroke-linejoin="round">
            ${defs}<rect width="864" height="500" fill="url(#pk-carton-deck)"/>
            <ellipse cx="432" cy="388" rx="244" ry="73" fill="#20120e" fill-opacity=".54"/>
            <g data-pk-container="box">${sortedFaces}</g>
            ${extent}${route}${gripper}${axes}</g>`;
    }

    function posterMarkup(fixture) {
        return `<svg xmlns="http://www.w3.org/2000/svg" width="${size[0]}" height="${size[1]}" viewBox="0 0 ${size[0]} ${size[1]}">
            <title>Sei colli nella soluzione di carico Insightfully</title>
            ${stageMarkup(fixture, fixture.items, finishAngle, 'B')}
        </svg>`;
    }

    function reserveCopy(element, variants) {
        const slot = document.createElement('div');
        slot.className = 'pk-copy-slot';
        element.before(slot);
        slot.append(element);
        // Keep the longest wrapped copy in the same grid cell, using the
        // actual locale, fonts and width without measuring during playback.
        for (const text of new Set(variants)) {
            const reserve = document.createElement(element.localName);
            reserve.className = element.className + ' pk-copy-reserve';
            reserve.setAttribute('aria-hidden', 'true');
            reserve.textContent = text;
            slot.append(reserve);
        }
    }

    function reserveOperation(stage, title, brief, parallel, scenarios) {
        const operation = stage.closest('.pk-operation');
        const slot = document.createElement('div');
        slot.className = 'pk-copy-slot';
        operation.before(slot);
        slot.append(operation);

        const parallelSize = parallel.closest('.pk-parallel-line').cloneNode(true);
        parallelSize.querySelector('[data-pk-parallel-status]').remove();
        for (const [scenario, steps] of Object.entries(scenarios)) {
            for (const step of steps) {
                const reserve = document.createElement('div');
                reserve.className = 'pk-operation pk-copy-reserve';
                reserve.dataset.pkCopyScenario = scenario;
                reserve.setAttribute('aria-hidden', 'true');
                for (const [element, key] of [[stage, 'stage'], [title, 'title'], [brief, 'brief']]) {
                    const copy = document.createElement(element.localName);
                    copy.className = element.className;
                    copy.textContent = t(step[key], step.values);
                    reserve.append(copy);
                }
                if (scenario === 'truck') reserve.append(parallelSize.cloneNode(true));
                slot.append(reserve);
            }
        }
    }

    function init(root, fixtures) {
        const find = (key) => root.querySelector(`[data-pk-${key}]`);
        const every = (key) => [...root.querySelectorAll(`[data-pk-${key}]`)];
        for (const pallet of every('plan-id')) {
            pallet.style.setProperty('--pk-entry', pallet.dataset.pkPlanEntry);
            pallet.style.setProperty('--pk-entry-lift', pallet.dataset.pkPlanLift + 'px');
        }
        const view = find('view');
        const scene = find('scene');
        const stage = find('stage');
        const title = find('title');
        const brief = find('brief');
        const candidate = find('candidate');
        const cartonAlert = find('carton-alert');
        const cartonAlertStage = find('carton-alert-stage');
        const cartonAlertTitle = find('carton-alert-title');
        const cartonAlertValue = find('carton-alert-value');
        const cartonAlertDetail = find('carton-alert-detail');
        const range = find('range');
        const play = find('play');
        const label = find('play-label');
        const previous = find('prev');
        const next = find('next');
        const parcelList = find('parcel-list');
        const boxParcels = [...parcelList.children];
        let parcels = every('parcel');
        let pickerRow;
        const readout = find('readout');
        const details = find('details');
        const scenarios = every('scenario');
        const orderList = find('order-list');
        const boxOrder = [...orderList.children];
        let order = every('order');
        const actions = every('robot-action');
        const actionNames = new Map(actions.map((element) =>
            [Number(element.dataset.pkRobotAction), element.querySelector('span')]));
        const viewRobot = find('view-robot');
        const viewRobotText = find('view-robot-text');
        const position = find('robot-position');
        const rotation = find('robot-rotation');
        const support = find('robot-support');
        const robotStatus = find('robot-status');
        const weightMap = find('weight-map');
        const cartonPlan = find('carton-mass-plan');
        const cartonMassX = find('carton-mass-x');
        const cartonMassZ = find('carton-mass-z');
        const quadrants = new Map(every('quadrant').map(zone => [Number(zone.dataset.pkQuadrant), zone]));
        const shares = new Map(every('quadrant-share').map(value => [Number(value.dataset.pkQuadrantShare), value]));
        const frontShare = find('weight-front');
        const rearShare = find('weight-rear');
        const lateralOffset = find('lateral-offset');
        const parallelStatus = find('parallel-status');
        const pose = find('pose');
        const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
        const race = window.InsightfullyPackingRace?.(root, fixtures.truck) ?? null;
        if (race) fixtures = { ...fixtures, truck: { ...fixtures.truck, items: race.optimized.map(move => move.item) } };
        const truckSteps = truckTimeline(fixtures.truck, race);
        const boxSteps = boxTimeline(fixtures.box);
        const lastTruckId = fixtures.truck.items.at(-1).id;
        reserveCopy(parallelStatus, [
            t('Muletto {number} · prepara {id} in banchina', {number: 2, id: lastTruckId}),
            t('Muletto {number} · {id} pronto, attende il varco', {number: 2, id: lastTruckId}),
        ]);
        reserveOperation(stage, title, brief, parallelStatus, {truck: truckSteps, box: boxSteps});
        reserveCopy(find('selected'), [
            t('Pallet {id}', {id: lastTruckId}),
            ...fixtures.box.items.map(item => item.id + ' · ' + t(item.label)),
        ]);
        const timelines = {
            truck: {steps: truckSteps, duration: truckSteps.at(-1).at + truckFinishDuration, motion: 900, angle: .98},
            box: {steps: boxSteps, duration: boxSteps.at(-1).at + boxFinishDuration, motion: 900, angle: startAngle},
        };
        let scenario = 'truck';
        let fixture = fixtures.truck;
        let timeline = timelines.truck;
        let placementSteps = [];
        let index = 0;
        let angle = timeline.angle;
        let cameraOffset = 0;
        let selected;
        let inspectedTruckPallet;
        let restoreTruckFocus = false;
        let playbackFrame;
        let startedAt;
        let elapsed = 0;
        let boxWaitElapsed = null;
        let renderedAt = -Infinity;
        let transport;
        let fullTour = true;
        let displayedCount = -1;
        let constraint = '';
        let playing = false;
        let seen = false;
        let resumeInView = false;
        let pointer;
        let moved = false;
        let shown = fixture.items;
        let lastMotion = {};

        function setRobotAction(action, labelOverride) {
            for (const element of actions) {
                const active = String(Number(element.dataset.pkRobotAction) === action);
                if (element.dataset.active !== active) element.dataset.active = active;
            }
            const id = timeline.steps[index].placed;
            viewRobot.hidden = action < 0 || !id || !candidate.hidden;
            if (viewRobot.hidden) return;
            const task = {action: labelOverride ?? actionNames.get(action).textContent, id};
            const moveIndex = placementSteps.indexOf(index);
            const driver = race?.optimized[moveIndex]?.driver ?? (moveIndex % 2);
            const status = scenario === 'truck' ?
                t('Muletto {number} · {action} {id}', {...task, number: driver + 1}) :
                t('Robot · {action} {id}', task);
            if (viewRobotText.textContent !== status) viewRobotText.textContent = status;
        }

        function labelSupport(item) {
            if (item.support) return t(scenario === 'truck' ? 'Pallet {id}' : 'Collo {id}', {id: item.support});
            return t(scenario === 'truck' ? 'Pianale' : 'Fondo del vano');
        }

        function buildTruckOrder() {
            const rows = new Map();
            for (const [position, item] of fixture.items.entries()) {
                if (!rows.has(item.row)) {
                    const row = document.createElement('li');
                    const label = document.createElement('span');
                    const items = document.createElement('div');
                    row.className = 'pk-order-row';
                    label.className = 'pk-order-label';
                    items.className = 'pk-order-items';
                    label.textContent = t('Fila {row}', {row: item.row});
                    row.append(label, items);
                    rows.set(item.row, {row, items});
                }
                const button = document.createElement('button');
                const step = document.createElement('span');
                const name = document.createElement('strong');
                button.type = 'button';
                button.className = 'pk-order-item';
                button.dataset.pkOrder = item.id;
                button.dataset.pkPalletLevel = String(item.level);
                step.className = 'pk-order-number';
                step.textContent = String(position + 1);
                name.textContent = item.id;
                button.append(step, name);
                rows.get(item.row).items.append(button);
            }
            orderList.replaceChildren(...[...rows.values()].map(({row}) => row));
        }

        function updateTruckPicker(item) {
            const row = item?.row ?? timeline.steps[index].row ?? fixture.items[0].row;
            if (row === pickerRow) return;
            pickerRow = row;
            parcels = fixture.items.filter(entry => entry.row === row).map(entry => {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'pk-parcel';
                button.dataset.pkParcel = entry.id;
                button.dataset.pkPalletLevel = String(entry.level);
                button.textContent = entry.id;
                button.setAttribute('aria-label', t('Pallet {id}', {id: entry.id}));
                return button;
            });
            parcelList.replaceChildren(...parcels);
        }

        function updatePlan() {
            const step = timeline.steps[index];
            const placed = step.placed ?? (step.status === 'valid' ? shown.at(-1)?.id : null);
            const item = fixture.items.find((parcel) => parcel.id === placed);
            order.forEach((button) => {
                const at = timeline.steps.findIndex((entry) => entry.placed === button.dataset.pkOrder);
                const i = placementSteps.indexOf(at);
                const current = at === index;
                button.dataset.state = current ? 'active' : at < index ? 'done' : i === shown.length ? 'next' : 'pending';
                const description = scenario === 'truck' ? 'Passaggio {index}, pallet {id}' : 'Passaggio {index}, collo {id}';
                button.setAttribute('aria-label', t(description, {index: i + 1, id: button.dataset.pkOrder}));
                if (current) button.setAttribute('aria-current', 'step');
                else button.removeAttribute('aria-current');
            });
            pose.hidden = !item;
            actionNames.get(1).textContent = t(scenario === 'truck' || step.fromRejected ? 'Trasferimento' : 'Orientamento');
            if (!item) {
                robotStatus.textContent = step.status === 'rejected' ? t('Posa esclusa dal piano') :
                    scenario === 'truck' ? t('In attesa del primo pallet') : t('In attesa del primo collo');
                setRobotAction(-1);
                return;
            }
            const description = scenario === 'truck' ? 'Passaggio {index} di {total} · Pallet {id}' : 'Passaggio {index} di {total} · Collo {id}';
            robotStatus.textContent = t(description, {
                index: shown.length, total: fixture.items.length, id: item.id,
            });
            position.textContent = item.position.map((value, i) =>
                ['X', 'Y', 'Z'][i] + ' ' + number.format(value)).join(' · ') + ' cm';
            const [width, height, depth] = item.size.map((value) => number.format(value));
            const size = `${width} × ${depth} × ${height} cm`;
            rotation.textContent = item.rotation ? t('Ruotato · {size}', {size}) : t('Orientamento iniziale');
            support.textContent = labelSupport(item);
            setRobotAction(step.placed ? 2 : -1);
        }

        function loadedTruckPallets() {
            return shown.slice(0, Math.max(0, displayedCount));
        }

        function inspectedPallet(loaded) {
            return loaded.find((entry) => entry.id === inspectedTruckPallet) ?? loaded.at(-1);
        }

        function updateSelection(speak = true) {
            const inspecting = scenario === 'truck' && race?.focused;
            const available = inspecting ? loadedTruckPallets() : shown;
            const item = inspecting ? inspectedPallet(available) : available.find((entry) => entry.id === selected);
            details.toggleAttribute('data-pk-inactive', !item);
            if (scenario === 'truck') updateTruckPicker(item);
            for (const button of parcels) {
                const id = button.dataset.pkParcel;
                button.disabled = !available.some((entry) => entry.id === id);
                button.setAttribute('aria-pressed', String(id === item?.id && !button.disabled));
            }
            if (!item) return;
            details.setAttribute('aria-live', speak ? 'polite' : 'off');
            find('selected').textContent = scenario === 'truck' ? t('Pallet {id}', {id: item.id}) :
                `${item.id} · ${t(item.label)}`;
            find('item-weight').textContent = `${number.format(item.weight)} kg`;
            find('item-support').textContent = labelSupport(item);
            find('item-capacity').textContent = scenario === 'truck' && !item.capacity ?
                t('Non impilabile') : `${number.format(item.capacity)} kg`;
            if (scenario === 'truck') {
                find('level').textContent = item.level === 2 ? t('Secondo livello') : t('Pianale');
                find('height').textContent = meters.format((item.position[1] + item.size[1]) / 100) + ' m';
            }
        }

        function updateCartonAlert(step, progress) {
            let state = '';
            if (scenario === 'box') {
                if (step.status === 'rejected' && progress >= rejectedAt) state = 'overload';
                else if (step.voidPhase === 'warn') state = 'void';
            }
            if (state === constraint) return;
            constraint = state;
            if (!cartonAlert) {
                candidate.hidden = state !== 'overload';
                if (!candidate.hidden) {
                    find('limit-value').textContent = t('{weight} kg > {capacity} kg', fixture.rejected);
                    find('limit-detail').textContent = t('Appoggio sovraccarico');
                }
                return;
            }
            if (!state) {
                cartonAlert.hidden = true;
                delete cartonAlert.dataset.state;
                return;
            }
            const overload = state === 'overload';
            const stageLabel = overload ? t('Limite di appoggio') : t('Protezione del carico');
            const titleLabel = overload ? t('Appoggio respinto') : t('Spazio da riempire');
            const value = overload ? t('{weight} kg > {capacity} kg', fixture.rejected) : '';
            const message = overload ? t('Il collo {id} supera la portata del collo {base}.', step.values) :
                t('I colli possono muoversi in questo spazio.');
            cartonAlertStage.textContent = stageLabel;
            cartonAlertTitle.textContent = titleLabel;
            cartonAlertValue.textContent = value;
            cartonAlertValue.hidden = !value;
            cartonAlertDetail.textContent = message;
            cartonAlert.dataset.state = state;
            cartonAlert.hidden = false;
        }

        const method = find('method');
        const methodStage = find('method-stage');
        const methodDecision = find('method-decision');
        const methodPose = find('method-pose');
        const methodSupport = find('method-support');
        const methodPayload = find('method-payload');
        let methodKey;

        function updateMethod(step, progress, state = null) {
            if (!method) return;
            const loaded = state?.placed ?? shown.slice(0, Math.max(0, displayedCount));
            const selection = scenario === 'truck' ? (race?.focused ? inspectedTruckPallet : null)
                : (!playing ? selected : null);
            const chosen = selection ? loaded.find((item) => item.id === selection) : null;
            const item = chosen ?? state?.latest ?? loaded.at(-1);
            const rejected = scenario === 'box' && step.status === 'rejected' && progress >= rejectedAt;
            const decision = rejected ? 'The base cannot carry this carton. Try another pose.' : state?.label ?? title.textContent;
            const mass = state?.mass ?? loaded.reduce((sum, item) => sum + item.weight, 0);
            const complete = state?.finished || step === timeline.steps.at(-1);
            const key = [scenario, step.status, item?.id, rejected, decision, loaded.length, mass, Boolean(chosen), complete].join('|');
            if (key === methodKey) return;
            methodKey = key;
            method.hidden = false;
            method.toggleAttribute('data-placement-rejected', rejected);
            methodStage.textContent = rejected ? 'Placement rejected'
                : chosen ? (scenario === 'truck' ? 'Selected pallet' : 'Selected carton')
                : step.status === 'compare' ? 'Compare the plans'
                : complete ? 'Load complete'
                : scenario === 'truck' ? 'Closest feasible placement' : 'Placement under constraints';
            methodDecision.textContent = decision;
            methodPayload.textContent = loaded.length + ' / ' + fixture.items.length + ' · ' +
                number.format(mass) + ' / ' + number.format(fixture.bin.maxWeight) + ' kg';

            if (rejected) {
                const proposal = fixture.rejected;
                methodPose.textContent = proposal.id + ' · ' + proposal.position.join(', ') + ' cm';
                methodSupport.textContent = proposal.support + ' · ' + proposal.weight + ' kg > ' + proposal.capacity + ' kg';
            } else if (item) {
                const support = item.support && fixture.items.find((entry) => entry.id === item.support);
                methodPose.textContent = item.id + ' · ' + item.position.join(', ') + ' cm';
                methodSupport.textContent = support
                    ? support.id + ' · ' + item.weight + ' / ' + support.capacity + ' kg' +
                        (item.supportSurfacePercent ? ' · ' + item.supportSurfacePercent + '% contact' : '')
                    : 'Floor · 0 cm above deck';
            } else {
                methodPose.textContent = '—';
                methodSupport.textContent = step.status === 'compare' ? '33 floor-only / 42 two-level' : 'Awaiting the first placement';
            }
            root.dispatchEvent(new CustomEvent('packing:placement', {detail: {scenario, itemId: item?.id ?? null}}));
        }

        function draw(motion = lastMotion) {
            lastMotion = motion;
            const step = timeline.steps[index];
            const renderer = scenario === 'truck' ? window.InsightfullyPackingTruck : stageMarkup;
            const progress = motion.progress ?? 1;
            updateCartonAlert(step, progress);
            const showRace = Boolean(race && scenario === 'truck' && step.status !== 'compare');
            if (transport && scenario === 'truck' && !showRace && race?.focused) restoreTruckFocus = true;
            race?.show(showRace);
            if (showRace) {
                if (restoreTruckFocus) {
                    race.setFocus(true);
                    restoreTruckFocus = false;
                    updateSelection(false);
                }
                const cursor = playing || elapsed > 0 ? elapsed :
                    step.at + (step.motion ? (progress >= 1 ? step.motion - 1 : step.motion * progress) : 0);
                const loaded = race.focused ? loadedTruckPallets() : [];
                const inspected = inspectedPallet(loaded);
                const state = race.draw(cursor - truckLead, angle, inspected?.id ?? selected, inspected?.support);
                updateMethod(step, progress, state);
                return;
            }
            updateMethod(step, progress);
            if (race && scenario === 'truck') return;
            scene.innerHTML = renderer(fixture, shown, angle, selected, {
                ...motion,
                fromRejected: step.fromRejected,
                item: motion.item ?? step.placed,
                progress,
                voidPhase: step.voidPhase,
                voidProgress: progress,
                robot: Boolean(step.placed),
                rejected: step.status === 'rejected' ? {progress} : null,
            });
        }

        function updateCartonPlan(placed, center) {
            if (!cartonPlan) return;
            cartonPlan.innerHTML = cartonMassPlan(fixture, placed);
            cartonMassX.textContent = center ? number.format(center[0]) : '—';
            cartonMassZ.textContent = center ? number.format(center[2]) : '—';
        }

        function updateWeightMap(item) {
            if (!weightMap) return;
            const face = item?.gravity ?? [0, 0, 0, 0];
            face.forEach((share, i) => {
                const fraction = unit(share / 100);
                quadrants.get(i).style.setProperty('--pk-zone-share', String(fraction));
                shares.get(i).textContent = percent.format(fraction);
            });
            const floor = item?.floorWeight ?? [0, 0, 0, 0];
            const front = unit((floor[0] + floor[1]) / 100);
            const rear = unit((floor[2] + floor[3]) / 100);
            frontShare.textContent = percent.format(front);
            rearShare.textContent = percent.format(rear);
            weightMap.style.setProperty('--pk-depth-share', String(item ? front : .5));
            if (scenario === 'box' && lateralOffset) {
                lateralOffset.textContent = item?.centerOfMass ?
                    number.format(Math.abs(item.centerOfMass[0] - fixture.bin.size[0] / 2)) + ' cm' : '—';
            }
        }

        function truckDriver(id) {
            const truckScene = root.dataset.packingRace === 'true'
                ? root.querySelector('[data-pk-race-scene="optimized"]') : scene;
            return [...truckScene.querySelectorAll('[data-pk-driver-pallet]')]
                .find(driver => driver.dataset.pkDriverPallet === id);
        }

        function updateParallelStatus() {
            if (!parallelStatus) return;
            const nextMove = timeline.steps[index + 1]?.placed;
            const driver = scenario === 'truck' && playing && !race && nextMove && truckDriver(nextMove);
            parallelStatus.hidden = !driver;
            if (!driver) return;
            const values = {number: driver.dataset.pkTruckForklift, id: nextMove};
            const copy = driver.dataset.pkDriverState === 'waiting' ?
                t('Muletto {number} · {id} pronto, attende il varco', values) :
                t('Muletto {number} · prepara {id} in banchina', values);
            if (parallelStatus.textContent !== copy) parallelStatus.textContent = copy;
        }

        function updateMetrics(progress = 1, refreshSelection = true) {
            const step = timeline.steps[index];
            const landed = !step.placed || progress >= (scenario === 'truck' ? truckSeat : boxSeat);
            const count = shown.length - Number(!landed);
            if (count === displayedCount) return;
            displayedCount = count;
            const loaded = shown.slice(0, count);
            const latest = loaded.at(-1);
            const depth = count ? Math.max(...loaded.map(item => item.position[2] + item.size[2])) -
                Math.min(...loaded.map(item => item.position[2])) : 0;
            find('count').innerHTML = `${count} <span>/ ${fixture.items.length}</span>`;
            find('mass').innerHTML = `${number.format(latest?.totalWeight ?? 0)} <span>kg</span>`;
            find('use').innerHTML = scenario === 'truck' ? `${meters.format(depth / 100)} <span>m</span>` :
                `${number.format(latest?.usedPercent ?? 0)} <span>%</span>`;
            if (scenario === 'truck') find('stack-count').textContent = number.format(loaded.filter(item => item.level === 2).length);
            updateWeightMap(latest);
            if (scenario === 'box') updateCartonPlan(loaded, latest?.centerOfMass);
            root.dataset.packingLoaded = String(count);
            if (refreshSelection && scenario === 'truck' && race?.focused) updateSelection(false);
        }

        function updateStep(nextIndex, speak = true, motion = {}) {
            index = nextIndex;
            const step = timeline.steps[index];
            const lastStep = timeline.steps.length - 1;
            shown = getPlaced(fixture, index, timeline.steps);
            const latest = shown.at(-1);
            const description = t(step.brief, step.values);
            if (step.placed && (playing || speak)) selected = step.placed;
            else if (step.status !== 'rejected' && !shown.some((item) => item.id === selected)) {
                selected = latest?.id;
            }
            root.dataset.packingStatus = step.status;
            const staging = scenario === 'truck' && step.status === 'ready';
            root.dataset.packingPhase = step.status === 'compare' ? 'compare' : staging ? 'staging' : 'load';
            if (!playing && step.status === 'compare') root.style.setProperty('--pk-compare-progress', '1');
            if (staging) root.style.setProperty('--pk-stage-entry', playing ? '0' : '1');
            stage.textContent = t(step.stage);
            const caption = t(step.title, step.values);
            title.textContent = caption;
            brief.textContent = description;
            updateMetrics(motion.progress, false);
            find('counter').textContent = `${index} / ${lastStep}`;
            range.value = index;
            range.style.setProperty('--pk-progress', `${Math.round(index / lastStep * 100)}%`);
            range.setAttribute('aria-valuetext', t('{index} di {last}. {title}.', {index, last: lastStep, title: caption}));
            previous.disabled = !index;
            next.disabled = index === lastStep;
            updateSelection(speak);
            updatePlan();
            if (speak) readout.textContent = `${caption}. ${description}`;
            draw(motion);
            updateParallelStatus();
        }

        function setPlaying(value) {
            playing = value;
            if (!value && parallelStatus) parallelStatus.hidden = true;
            root.dataset.packingPlaying = String(value);
            find('play-icon').hidden = value;
            find('pause-icon').hidden = !value;
            const canResume = boxWaitElapsed !== null || (elapsed > 0 && elapsed < timeline.duration);
            label.textContent = t(value ? 'Pausa' : canResume ? 'Riprendi' :
                fullTour && scenario === 'box' && elapsed >= timeline.duration ? 'Riproduci tutto' : 'Riproduci');
            transport?.update(elapsed, timeline.duration, value);
        }

        function stop(keepCurrentTime = false) {
            if (!keepCurrentTime) {
                elapsed = 0;
                boxWaitElapsed = null;
            }
            cancelAnimationFrame(playbackFrame);
            startedAt = undefined;
            setPlaying(false);
        }

        function renderAt(time, newIndex, speak = false) {
            elapsed = time;
            const step = timeline.steps[newIndex];
            const age = time - step.at;
            const rejected = step.status === 'rejected';
            // Clamp the parcel at the rejected pose while the warning is visible.
            const movement = rejected ? rejectedAt * unit(age / rejectedApproachDuration) :
                unit(age / (step.motion ?? timeline.motion));
            const progress = reduce.matches ? Number(!rejected || movement >= rejectedAt) :
                scenario === 'truck' && step.placed && !race ? truckProgress(movement) : movement;
            const closing = timeline.steps.at(-1).at;
            const closingDuration = scenario === 'truck' ? truckFinishDuration : boxFinishDuration;
            const cameraTravel = scenario === 'truck' ? .24 : finishAngle - timeline.angle;
            const cameraProgress = reduce.matches ? 0 : ease(unit((time - closing) / closingDuration));
            angle = timeline.angle + cameraOffset + cameraTravel * cameraProgress;
            const motion = {item: step.placed, progress};
            if (newIndex !== index || speak) updateStep(newIndex, speak, motion);
            else if (step.placed || step.status === 'rejected' || step.voidPhase || newIndex === timeline.steps.length - 1 ||
                (race && scenario === 'truck' && step.status !== 'compare')) {
                updateMetrics(progress);
                draw(motion);
            }
            if (step.status === 'compare') {
                const reveal = reduce.matches ? 1 : unit((time - step.at) / compareRevealDuration);
                root.style.setProperty('--pk-compare-progress', reveal.toFixed(3));
            } else if (scenario === 'truck' && step.status === 'ready') {
                const entry = reduce.matches ? 1 : ease(unit((time - step.at) / 650));
                root.style.setProperty('--pk-stage-entry', entry.toFixed(3));
            }
            if (step.placed && scenario === 'truck') {
                const state = truckDriver(step.placed)?.dataset.pkDriverState;
                if (state === 'return') setRobotAction(2, t('Rientro in banchina'));
                else if (state === 'place') setRobotAction(2);
                else if (state === 'lift' && progress >= .55) setRobotAction(3);
                else if (state === 'transfer') setRobotAction(1);
                else setRobotAction(state ? 0 : -1);
            } else if (step.fromRejected) {
                setRobotAction(progress >= .60 ? 2 : 1);
            } else if (step.placed) {
                setRobotAction(progress >= .62 ? 2 : progress >= .28 ? 1 : 0);
            }
            updateParallelStatus();
            transport?.update(elapsed, timeline.duration, playing);
        }

        function tick(now) {
            if (!playing) return;
            startedAt ??= now - elapsed - (boxWaitElapsed ?? 0);
            if (boxWaitElapsed !== null) {
                boxWaitElapsed = now - startedAt - timeline.duration;
                if (boxWaitElapsed >= boxTransitionDelay) {
                    const active = document.activeElement;
                    const needsFocus = active === find('race-back') || active === find('race-expand');
                    configureScenario('box');
                    updateStep(0, false);
                    transport?.update(elapsed, timeline.duration, playing);
                    if (needsFocus) scenarios.find(button => button.dataset.pkScenario === 'box')?.focus({preventScroll: true});
                }
                playbackFrame = requestAnimationFrame(tick);
                return;
            }
            const time = Math.min(timeline.duration, now - startedAt);
            const newIndex = timeline.steps.findLastIndex((step) => step.at <= time);
            if (newIndex === index && time < timeline.duration && now - renderedAt < 30) {
                playbackFrame = requestAnimationFrame(tick);
                return;
            }
            renderedAt = now;
            renderAt(time, newIndex);
            if (time < timeline.duration) {
                playbackFrame = requestAnimationFrame(tick);
                return;
            }
            if (scenario === 'truck' && fullTour) {
                // Start the hold after drawing the final truck frame.
                boxWaitElapsed = 0;
                startedAt = now - timeline.duration;
                playbackFrame = requestAnimationFrame(tick);
                return;
            }
            stop(true);
            readout.textContent = t('Riproduzione completata.');
        }

        function start(fromTransport = false) {
            if (playing) return;
            if (boxWaitElapsed === null) {
                if (!fromTransport && scenario === 'truck' && race?.focused && (!elapsed || elapsed >= timeline.duration)) {
                    const last = index === timeline.steps.length - 1;
                    const step = timeline.steps[last ? 1 : index];
                    elapsed = step.at + Math.max(0, (step.motion ?? 0) - 1);
                    if (last) updateStep(1, false);
                }
                if (elapsed >= timeline.duration) {
                    if (scenario === 'box' && fullTour) configureScenario('truck');
                    else elapsed = 0;
                }
                if (!elapsed) {
                    angle = timeline.angle + cameraOffset;
                    selected = undefined;
                    updateStep(0, false);
                    if (scenario === 'truck' && !reduce.matches) root.style.setProperty('--pk-compare-progress', '0');
                }
            }
            startedAt = null;
            setPlaying(true);
            playbackFrame = requestAnimationFrame(tick);
        }

        function seek(time) {
            seen = true;
            resumeInView = false;
            startedAt = undefined;
            boxWaitElapsed = null;
            const bounded = Math.min(timeline.duration, Math.max(0, time));
            const step = timeline.steps.findLastIndex((entry) => entry.at <= bounded);
            renderAt(bounded, step);
        }

        function goTo(newIndex, anchor = null) {
            seen = true;
            resumeInView = false;
            inspectedTruckPallet = undefined;
            const position = Math.min(timeline.steps.length - 1, Math.max(0, newIndex));
            const step = timeline.steps[position];
            if (step.placed) selected = step.placed;
            else if (step.status === 'rejected') selected = fixture.rejected.support;
            if (!transport) {
                if (playing) seek(step.at);
                else updateStep(position);
                return;
            }
            const nextAt = timeline.steps[position + 1]?.at;
            const previewTime = nextAt === undefined ? timeline.duration :
                Math.min(nextAt - 1, step.at + (step.motion ?? (step.status === 'compare' ? compareRevealDuration : 650)));
            transport.jumpTo(playing ? step.at : previewTime, anchor);
            updateSelection(false);
            readout.textContent = t(step.title, step.values) + '. ' + t(step.brief, step.values);
        }

        function rotate(by) {
            seen = true;
            resumeInView = false;
            stop(Boolean(transport) || (scenario === 'truck' && Boolean(race)));
            angle += by;
            cameraOffset += by;
            draw();
        }

        function select(id) {
            if (scenario === 'truck' && race?.focused) {
                if (!loadedTruckPallets().some((item) => item.id === id)) return;
                inspectedTruckPallet = id;
                updateSelection();
                if (!playing) draw();
                return;
            }
            if (!shown.some((item) => item.id === id)) return;
            seen = true;
            resumeInView = false;
            stop(Boolean(transport));
            selected = id;
            updateSelection();
            draw();
        }

        function configureScenario(key) {
            scenario = key;
            fixture = fixtures[scenario];
            timeline = timelines[scenario];
            placementSteps = timeline.steps.flatMap((step, index) => step.placed ? [index] : []);
            elapsed = 0;
            boxWaitElapsed = null;
            startedAt = undefined;
            renderedAt = -Infinity;
            angle = timeline.angle;
            cameraOffset = 0;
            restoreTruckFocus = false;
            selected = undefined;
            inspectedTruckPallet = undefined;
            displayedCount = -1;
            root.dataset.packingScenario = scenario;
            range.max = String(timeline.steps.length - 1);
            const truck = scenario === 'truck';
            find('plan').hidden = truck;
            find('counter').hidden = truck;
            pickerRow = undefined;
            if (truck) {
                root.style.setProperty('--pk-compare-progress', '1');
                buildTruckOrder();
            } else {
                orderList.replaceChildren(...boxOrder);
                parcelList.replaceChildren(...boxParcels);
            }
            order = every('order');
            parcels = every('parcel');
            const [width, height, depth] = fixture.bin.size;
            find('container-name').textContent = truck ? t('Semirimorchio') : t('Scatola');
            find('container-size').textContent = truck ?
                [depth, width, height].map(value => meters.format(value / 100)).join(' × ') + ' m' :
                `${width} × ${depth} × ${height} cm`;
            find('count-label').textContent = truck ? t('Pallet caricati') : t('Colli caricati');
            find('use-label').textContent = truck ? t('Lunghezza del lotto') : t('Volume occupato');
            find('inspect-label').textContent = truck ? t('Seleziona un pallet') : t('Seleziona un collo');
            find('timeline-label').textContent = truck ? t('Avanzamento del carico') : t('Passaggi di carico');
            find('plan-caption').textContent = truck ? t('Segui le file dal fondo. Seleziona un pallet per vedere la sua posa.') :
                t('Seleziona un collo per vedere il suo passaggio.');
            find('capacity-label').textContent = truck ? t('Carico massimo sopra il pallet') : t('Carico massimo sopra il collo');
            parcelList.setAttribute('aria-label', truck ? t('Pallet nella fila') : t('Colli caricati'));
            find('robot-title').textContent = truck ? t('Movimentazione a banchina') : t('Sequenza per il robot');
            actionNames.get(1).textContent = truck ? t('Trasferimento') : t('Orientamento');
            scenarios.forEach((control) => control.setAttribute('aria-pressed', String(control.dataset.pkScenario === scenario)));
        }

        function chooseScenario(key) {
            if (key === scenario) return;
            seen = true;
            resumeInView = false;
            const wasPlaying = playing;
            stop();
            fullTour = key === 'truck';
            configureScenario(key);
            if (wasPlaying) start();
            else if (reduce.matches) goTo(timeline.steps.length - 1);
            else {
                updateStep(0, false);
                transport?.update(elapsed, timeline.duration, playing);
            }
        }

        function downloadPlan() {
            const plan = {
                scenario,
                purpose: 'illustrative 3D placement plan',
                engine: {revision: fixture.prototypeRevision, method: fixture.method},
                ...(fixture.optimization ? {optimization: fixture.optimization} : {}),
                units: {length: 'cm', mass: 'kg', weightDistribution: 'percent'},
                weightZoneOrder: {
                    transverse: ['lower left', 'lower right', 'upper left', 'upper right'],
                    floor: ['far left', 'far right', 'near left', 'near right'],
                },
                coordinateFrame: {
                    axes: ['width', 'height', 'depth'],
                    positionReference: 'minimum X, Y and Z corner of the placed parcel',
                    ...(scenario === 'truck' ? {depthDirection: 'front bulkhead to rear doors'} : {}),
                },
                containerSize: fixture.bin.size,
                placements: fixture.items.map((item, index) => ({
                    order: index + 1,
                    parcel: item.id,
                    mass: item.weight,
                    ...(scenario === 'truck' ? {
                        row: item.row, lane: item.lane + 1, level: item.level,
                        upperLoadCapacity: item.capacity, supportSurfacePercent: item.supportSurfacePercent,
                    } : {}),
                    weightAfterPlacement: {transverse: item.gravity, floor: item.floorWeight, center: item.centerOfMass},
                    actions: [
                        {action: 'pick', parcel: item.id},
                        {action: 'orient', axesFromInput: orientationAxes[item.rotation]},
                        {action: 'place', position: item.position, size: item.size, support: item.support},
                    ],
                })),
            };
            const file = new Blob([JSON.stringify(plan, null, 2) + '\n'], {type: 'application/json'});
            const url = URL.createObjectURL(file);
            const link = document.createElement('a');
            link.href = url;
            link.download = `insightfully-piano-carico-${scenario}.json`;
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        }

        play.addEventListener('click', () => {
            seen = true;
            resumeInView = false;
            if (playing) stop(true);
            else start();
        });
        range.addEventListener('input', () => goTo(Number(range.value), range));
        previous.addEventListener('click', () => goTo(index - 1, previous));
        next.addEventListener('click', () => goTo(index + 1, next));
        for (const button of every('orbit')) {
            button.addEventListener('click', () => rotate(Number(button.dataset.pkOrbit) * 0.30));
        }
        find('reset').addEventListener('click', () => rotate(transport ? -cameraOffset : timeline.angle - angle));
        parcelList.addEventListener('click', (event) => {
            const id = event.target.closest('[data-pk-parcel]')?.dataset.pkParcel;
            if (id) select(id);
        });
        for (const button of scenarios) {
            button.addEventListener('click', () => chooseScenario(button.dataset.pkScenario));
        }
        orderList.addEventListener('click', (event) => {
            const button = event.target.closest('[data-pk-order]');
            if (!button) return;
            selected = button.dataset.pkOrder;
            const step = timeline.steps.findIndex((entry) => entry.placed === selected);
            if (step >= 0) goTo(step, button);
        });
        root.querySelector('[data-pk-race-scene="optimized"]')?.addEventListener('click', (event) => {
            const pallet = event.target.closest('[data-pk-item]')?.dataset.pkItem;
            if (pallet) select(pallet);
        });
        find('export').addEventListener('click', downloadPlan);
        function showTruckDetail(value) {
            const control = race?.setFocus(value);
            if (!control) return;
            restoreTruckFocus = false;
            inspectedTruckPallet = undefined;
            updateSelection(false);
            draw();
            control.focus({preventScroll: true});
            control.scrollIntoView({block: 'nearest', inline: 'nearest', behavior: 'instant'});
        }
        find('race-expand')?.addEventListener('click', () => showTruckDetail(true));
        find('race-back')?.addEventListener('click', () => showTruckDetail(false));
        root.addEventListener('keydown', (event) => {
            if (event.key !== 'Escape' || !race?.focused || event.defaultPrevented) return;
            event.preventDefault();
            showTruckDetail(false);
        });
        view.addEventListener('keydown', (event) => {
            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                event.preventDefault();
                rotate(event.key === 'ArrowLeft' ? -0.22 : 0.22);
            }
        });
        view.addEventListener('pointerdown', (event) => {
            if (event.button !== 0 || !event.isPrimary) return;
            pointer = { id: event.pointerId, x: event.clientX, angle, item: event.target.closest('[data-pk-item]')?.dataset.pkItem };
            moved = false;
        });
        view.addEventListener('pointermove', (event) => {
            if (!pointer || event.pointerId !== pointer.id) return;
            const dx = event.clientX - pointer.x;
            if (!moved && Math.abs(dx) < 5) return;
            if (!moved) {
                seen = true;
                resumeInView = false;
                stop(Boolean(transport));
                view.setPointerCapture(pointer.id);
                view.classList.add('pk-dragging');
            }
            moved = true;
            const newAngle = pointer.angle + dx * 0.012;
            cameraOffset += newAngle - angle;
            angle = newAngle;
            draw();
        });
        const finishPointer = (event) => {
            if (!pointer || event.pointerId !== pointer.id) return;
            if (!moved && event.type === 'pointerup' && pointer.item) select(pointer.item);
            pointer = null;
            view.classList.remove('pk-dragging');
        };
        view.addEventListener('pointerup', finishPointer);
        view.addEventListener('pointercancel', finishPointer);
        view.addEventListener('lostpointercapture', finishPointer);

        root.querySelector('.pk-poster').hidden = true;
        view.tabIndex = 0;
        scene.removeAttribute('hidden');
        for (const element of every('ui')) element.hidden = false;
        configureScenario('truck');
        updateStep(reduce.matches ? timeline.steps.length - 1 : 0, false);
        const controls = play.closest('.pk-controls');
        transport = window.createProjectTimeline?.({
            root,
            after: next.closest('.pk-arrows'),
            duration: timeline.duration,
            isPlaying: () => playing,
            pause: () => {
                seen = true;
                resumeInView = false;
                stop(true);
            },
            play: () => {
                seen = true;
                resumeInView = false;
                start(true);
            },
            seek,
        });
        if (transport) {
            controls.toggleAttribute('data-project-timeline-enhanced', true);
            play.hidden = true;
            range.closest('.pk-timeline').hidden = true;
            if (reduce.matches) seek(timeline.duration);
            else transport.update(elapsed, timeline.duration, playing);
        }
        window.observeProjectPlayback?.(view.closest('.pk-viewport'), () => {
            if (seen && !resumeInView) return;
            seen = true;
            resumeInView = false;
            start();
        }, (reason) => {
            if (!playing) return;
            resumeInView = reason !== 'reduced-motion';
            stop(true);
        });
    }

    async function loadFixtures(root) {
        let fixtures;
        try {
            if (root.dataset.packingSrc) {
                const response = await fetch(root.dataset.packingSrc);
                if (!response.ok) return;
                fixtures = await response.json();
            } else {
                // Older open copies of the page still contain the inline fixture.
                fixtures = JSON.parse(root.dataset.packingFixture);
            }
        } catch {
            // The server-rendered poster and load comparison stay visible.
            return;
        }
        if (!fixtures?.box?.items?.length || !fixtures?.truck?.items?.length) return;
        init(root, fixtures);
    }

    if (typeof document !== 'undefined') {
        document.querySelectorAll('[data-packing-demo]').forEach(loadFixtures);
    } else if (typeof module !== 'undefined') {
        module.exports = { stageMarkup, posterMarkup, boxTimeline, truckTimeline, getPlaced, startAngle, finishAngle };
    }
})();
