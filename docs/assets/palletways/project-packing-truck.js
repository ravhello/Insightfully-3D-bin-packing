(() => {
    'use strict';

    const floorHeight = 121;
    const palletHeight = 14.4;
    const seatedAt = .75;
    const deckColors = ['#d29c71', '#7da99e', '#97b5cf', '#c19ab4', '#d6bb79', '#9caa78', '#d99f86', '#8db7b3', '#a2a3cb', '#c5ad8b', '#92a7a3', '#c58491'];
    const wood = ['#cd9c67', '#a67749', '#7a5137', '#ad7b4e'];
    const amber = ['#ffe2a0', '#e3a459', '#9d592f', '#b77b45'];
    const teal = ['#b2ead6', '#63b4a1', '#326e66', '#478a7c'];
    const steel = ['#727886', '#535967', '#313947', '#414755'];
    const number = new Intl.NumberFormat(window.InsightfullyI18n?.locale, { maximumFractionDigits: 2 });
    const fmt = (n) => n.toFixed(1);
    const mix = (a, b, t) => a + (b - a) * t;
    const clamp = (n) => Math.min(1, Math.max(0, n));
    const blend = (t, from, to) => {
        const ratio = clamp((t - from) / (to - from));
        return ratio * ratio * (3 - 2 * ratio);
    };
    const palette = (hex) => {
        const rgb = [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16));
        return [1.12, .88, .66, .76].map((scale) =>
            '#' + rgb.map((channel) => Math.min(255, Math.round(channel * scale)).toString(16).padStart(2, '0')).join(''));
    };
    const deckPalettes = deckColors.map(palette);
    const upperPalettes = deckPalettes.map(colors => colors.map(hex => palette(hex)[0]));

    function yard(width, depth, items) {
        const rows = 6;
        const columns = Math.ceil(items.length / (2 * rows));
        const sideDepth = 1450;
        const edge = 267 + (columns - 1) * 144 + 65;
        const homes = [{x: -101, z: depth + sideDepth}, {x: width + 101, z: depth + sideDepth}]
            .map(home => ({...home, lift: 0, yaw: 0, state: 'park'}));
        const slots = items.map((item, index) => {
            const driver = index % 2;
            const palletIndex = Math.floor(index / 2);
            const column = Math.floor(palletIndex / rows);
            const line = palletIndex % rows;
            const [w, , length] = item.size;
            const lateral = 254 + column * 144;
            const x = driver ? width + lateral : -lateral;
            const z = depth + 764 - line * 132;
            return {x, z, position: [x - w / 2, 0, z - length / 2]};
        });
        return {homes, slots, edge, sideDepth};
    }

    function dockApproach(progress, home, lane) {
        const t = progress;
        const u = 1 - t;
        const span = (home.z - lane.z) * .32;
        const x = mix(home.x, lane.x, t * t * (3 - 2 * t));
        const firstZ = home.z - span;
        const secondZ = lane.z + span;
        const z = home.z * u ** 3 + 3 * firstZ * u ** 2 * t + 3 * secondZ * u * t ** 2 + lane.z * t ** 3;
        const dx = (lane.x - home.x) * 6 * u * t;
        const dz = 3 * ((firstZ - home.z) * u ** 2 + 2 * (secondZ - firstZ) * u * t + (lane.z - secondZ) * t ** 2);
        return {x, z, yaw: Math.atan2(dx, -dz)};
    }

    function loaded(item, pose, reach) {
        const [width, , length] = item.size;
        return {position: [pose.x - width / 2, pose.lift, pose.z - reach - length / 2], pose};
    }

    function pickupPosition(item, slot, progress, depth, home) {
        const reach = 191 - item.size[2] * .25;
        const pickup = slot.z + reach;
        const align = {x: slot.x, z: depth + 1140};
        const pose = {x: align.x, z: align.z, yaw: 0, lift: 0, state: 'pickup'};
        if (progress < .23) {
            Object.assign(pose, dockApproach(blend(progress, 0, .23), home, align));
        } else if (progress < .49) {
            pose.z = mix(align.z, pickup, blend(progress, .23, .49));
        } else if (progress < .57) {
            pose.z = pickup;
            pose.lift = 12 * blend(progress, .49, .57);
            pose.state = 'lift';
        } else if (progress < .81) {
            pose.z = mix(pickup, align.z, blend(progress, .57, .81));
            pose.lift = 12;
        } else {
            Object.assign(pose, dockApproach(1 - blend(progress, .81, 1), home, align));
            pose.lift = 12;
            if (progress === 1) pose.state = 'waiting';
        }
        return {forklift: pose, pallet: progress < .49 ? null : loaded(item, pose, reach)};
    }

    function loadingPosition(item, progress, depth, home, first, slot) {
        if (first && progress < .23) return pickupPosition(item, slot, progress / .23, depth, home);

        const [x, y, z] = item.position;
        const [width, , length] = item.size;
        const lane = x + width / 2;
        const reach = 191 - length * .25;
        const gate = {x: lane, z: depth + 320};
        const seat = z + length / 2 + reach;
        const approach = seat + (y > 0 ? length + 8 : 42);
        const clear = seat + 124;
        const out = {x: lane, z: depth + 1040};
        const carried = 12;
        const raised = y + 9;
        const start = first ? .23 : 0;
        const join = first ? .40 : .29;

        const pose = {x: lane, z: approach, lift: carried, yaw: 0, state: 'transfer'};
        if (progress < join) {
            Object.assign(pose, dockApproach(blend(progress, start, join), home, gate));
        } else if (progress < .55) {
            pose.z = mix(gate.z, approach, blend(progress, join, .55));
        } else if (progress < seatedAt) {
            pose.z = mix(approach, seat, blend(progress, .67, .72));
            // Raise only at the destination, clear of the supporting load.
            pose.lift = mix(carried, raised, blend(progress, .55, .67)) - 9 * blend(progress, .72, seatedAt);
            pose.state = y > 0 && progress < .67 ? 'lift' : 'place';
        } else if (progress < .84) {
            // Withdraw the forks at placement height before lowering them to travel.
            pose.z = mix(seat, clear, blend(progress, seatedAt, .84));
            pose.lift = y;
            pose.state = 'return';
        } else if (progress < .93) {
            pose.z = mix(clear, out.z, blend(progress, .84, .93));
            pose.lift = y * (1 - blend(progress, .84, .91));
            pose.state = 'return';
        } else {
            Object.assign(pose, dockApproach(1 - blend(progress, .93, 1), home, out));
            pose.lift = 0;
            pose.state = progress === 1 ? 'park' : 'return';
        }

        return {forklift: pose, pallet: progress < seatedAt ? loaded(item, pose, reach) : null};
    }

    function cameraFor([width, height, depth], angle, {edge, sideDepth}) {
        const yaw = angle - 1.84;
        const s = Math.sin(yaw);
        const c = Math.cos(yaw);
        const pitch = .43;
        const elevation = Math.sqrt(1 - pitch * pitch);
        const raw = ([x, y, z]) => {
            const forward = x * s + z * c;
            return [x * c - z * s, forward * pitch - y * elevation, forward * elevation + y * pitch];
        };
        const envelope = [
            ...[0, width].flatMap(x => [0, depth].flatMap(z => [-floorHeight, height].map(y => [x, y, z]))),
            ...[0, width].flatMap(x => [-floorHeight, 255].map(y => [x, y, -402])),
            ...[-edge, width + edge].flatMap(x => [depth, depth + sideDepth + 112].flatMap(z => [-floorHeight, 200].map(y => [x, y, z]))),
        ].map(raw);
        const limits = [0, 1].map(axis => {
            const values = envelope.map(point => point[axis]);
            return [Math.min(...values), Math.max(...values)];
        });
        const scale = Math.min(815 / (limits[0][1] - limits[0][0]), 398 / (limits[1][1] - limits[1][0]));
        const center = limits.map(([low, high]) => (low + high) / 2);
        return {
            viewer: [s, c],
            project: (point) => {
                const [x, y, z] = raw(point);
                return [(x - center[0]) * scale + 432, (y - center[1]) * scale + 254, z];
            },
        };
    }

    function drawing(camera, surfaces = []) {
        const { project, viewer: [s, c] } = camera;
        const points = (coordinates) => coordinates.map(project).map(([x, y]) => fmt(x) + ',' + fmt(y)).join(' ');
        const polygon = (coordinates, attrs) => `<polygon points="${points(coordinates)}" ${attrs}/>`;
        const line = (start, end, attrs) => `<polyline points="${points([start, end])}" fill="none" ${attrs}/>`;
        const face = (coordinates, attrs, id = '') => {
            const depth = coordinates.reduce((sum, point) => sum + project(point)[2], 0) / coordinates.length;
            const item = id ? ` data-pk-item="${id}"` : '';
            surfaces.push({ depth, markup: polygon(coordinates, attrs + item) });
        };
        const ring = (x, y, z, rad, thick, color) => {
            const coordinates = Array.from({ length: 22 }, (_, i) => {
                const theta = i / 22 * Math.PI * 2;
                return [x + thick, y + Math.sin(theta) * rad, z + Math.cos(theta) * rad];
            });
            face(coordinates, `fill="${color}" stroke="#181d26" stroke-width=".65"`);
        };
        const block = ([x, y, z], [w, h, d], colors, opts = {}) => {
            const right = x + w;
            const end = z + d;
            const top = y + h;
            const edge = opts.edge || '#26313b';
            const part = (points, index) => face(points,
                `fill="${colors[index]}" stroke="${edge}" stroke-opacity="${opts.edge ? .85 : .49}" stroke-width="${opts.edge ? 1.15 : .6}"`, opts.id);
            const sideX = s >= 0 ? right : x;
            const sideZ = c >= 0 ? end : z;
            part([[x, top, z], [right, top, z], [right, top, end], [x, top, end]], 0);
            part([[sideX, y, z], [sideX, y, end], [sideX, top, end], [sideX, top, z]], 1);
            part([[x, y, sideZ], [right, y, sideZ], [right, top, sideZ], [x, top, sideZ]], c >= 0 ? 2 : 3);
        };
        return { project, points, polygon, line, face, ring, block, surfaces, s, c };
    }

    function turnedDrawing(camera, surfaces, [centerX, centerZ], angle, widthScale) {
        const sin = Math.sin(angle);
        const cos = Math.cos(angle);
        const [s, c] = camera.viewer;
        return drawing({
            viewer: [s * cos + c * sin, c * cos - s * sin],
            project: ([x, y, z]) => {
                const localX = (x - centerX) * widthScale;
                const localZ = z - centerZ;
                return camera.project([centerX + localX * cos - localZ * sin, y, centerZ + localX * sin + localZ * cos]);
            },
        }, surfaces);
    }

    function dock(draw, width, depth, yardPlan) {
        const { polygon, line } = draw;
        const left = -yardPlan.edge;
        const right = width + yardPlan.edge;
        const rear = depth + yardPlan.sideDepth + 112;
        const ground = -floorHeight;
        const floor = [[left, 0, depth + 2], [right, 0, depth + 2], [right, 0, rear], [left, 0, rear]];
        let markup = polygon([[left, ground, depth + 2], [right, ground, depth + 2], floor[1], floor[0]],
            'fill="#75615a" stroke="#ae9180" stroke-width="1.25"');
        const side = draw.s >= 0 ? right : left;
        markup += polygon([[side, 0, depth + 2], [side, ground, depth + 2], [side, ground, rear], [side, 0, rear]],
            'fill="#493e3d" stroke="#967c70" stroke-width="1.05"');
        markup += polygon(floor, 'fill="#746b6c" stroke="#b09a90" stroke-width="1.2"');

        const crossways = yardPlan.parallel ? yardPlan.slots.filter((_, i) => i % 2 === 0)
            .map(slot => slot.aisle) : [depth + 287, depth + 562, depth + 836, depth + 1112, depth + 1388];
        for (const z of new Set(crossways)) {
            markup += line([left, .2, z], [right, .2, z], 'stroke="#e4c4a8" stroke-opacity=".20" stroke-width=".95"');
        }
        if (yardPlan.parallel) {
            for (const side of [0, 1]) {
                for (const driver of [0, 1]) {
                    const x = teamRoad(width, side, driver);
                    const color = driver ? '#9ad9c9' : '#f5bc72';
                    markup += line([x, .3, depth + 66], [x, .3, yardPlan.cross],
                        'stroke="' + color + '" stroke-opacity=".46" stroke-width="1.5" stroke-dasharray="7 7"');
                    markup += polygon([[x - 57, .4, depth + 27], [x + 57, .4, depth + 27],
                        [x + 57, .4, depth + 275], [x - 57, .4, depth + 275]],
                        'fill="' + color + '" fill-opacity=".08" stroke="' + color +
                        '" stroke-opacity=".52" stroke-width="1.45" stroke-dasharray="6 4"');
                }
            }
            markup += line([teamRoad(width, 0, 1), .3, yardPlan.cross],
                [teamRoad(width, 1, 1), .3, yardPlan.cross],
                'stroke="#eac37f" stroke-opacity=".62" stroke-width="1.45" stroke-dasharray="8 5"');
        } else {
            for (const x of [left + 92, -164, width + 164, right - 92]) {
                markup += line([x, .2, depth + 24], [x, .2, depth + 841],
                    'stroke="#eac37f" stroke-opacity=".66" stroke-width="1.45" stroke-dasharray="8 5"');
            }
            for (const x of [-101, width + 101]) {
                const color = x < 0 ? '#f5bc72' : '#9ad9c9';
                for (const z of [depth + yardPlan.sideDepth - 362, depth + yardPlan.sideDepth - 110]) {
                    markup += line([x - 74, .3, z], [x + 74, .3, z], 'stroke="#312d33" stroke-width="4"');
                    markup += line([x - 73, .4, z], [x + 73, .4, z], 'stroke="' + color + '" stroke-opacity=".83" stroke-width="2.25" stroke-dasharray="5 6"');
                }
                markup += polygon([[x - 55, .4, depth + yardPlan.sideDepth - 57], [x + 55, .4, depth + yardPlan.sideDepth - 57], [x + 55, .4, rear - 12], [x - 55, .4, rear - 12]],
                    'fill="' + color + '" fill-opacity=".09" stroke="' + color + '" stroke-opacity=".59" stroke-width="1.35" stroke-dasharray="6 4"');
            }
        }
        for (const x of [-40, width + 14]) {
            markup += polygon([[x, -20, depth + 4], [x + 23, -20, depth + 4], [x + 23, -52, depth + 4], [x, -52, depth + 4]],
                'fill="#252630" stroke="#a78b7b" stroke-width="1.1"');
            for (let stripe = 0; stripe < 3; stripe++) {
                markup += line([x + 1, -22 - stripe * 10, depth + 4], [x + 22, -30 - stripe * 10, depth + 4],
                    'stroke="#efb765" stroke-width="2.4"');
            }
        }
        markup += polygon([[1, 1, depth - 11], [width - 1, 1, depth - 11], [width - 7, .2, depth + 34], [7, .2, depth + 34]],
            'fill="#596971" stroke="#cfb19b" stroke-width="1.3"');
        for (const z of [depth + 1, depth + 8, depth + 15, depth + 22, depth + 29]) {
            markup += line([10, 1.5, z], [width - 10, 1.5, z], 'stroke="#b7c8c8" stroke-opacity=".42" stroke-width=".8"');
        }
        return markup;
    }

    function tractor(draw, gear, width) {
        const { face, line, polygon, s, c } = draw;
        const { block, ring } = gear;
        const left = 5;
        const right = width - 5;
        const isLeft = s < 0;
        const side = isLeft ? left : right;
        const direction = isLeft ? -1 : 1;
        const sidePanel = side + direction * .5;
        const cabin = ['#d4c8b7', '#ae9d8b', '#8e8176', '#aea697'];
        const frame = 'stroke="#e0cfba" stroke-width="1.25"';
        const steelRim = '#817d80';

        block([28, -62, -332], [width - 56, 32, 492], steel);
        block([26, -76, -143], [46, 37, 102], ['#bbb4ae', '#8e8782', '#605758', '#a29991']);
        block([width - 65, -69, -139], [41, 22, 107], steel);
        for (const axle of [-300, -13, 114]) {
            for (const x of [16, width - 16]) {
                ring(x, -67, axle, 52, 0, '#232735');
                ring(x, -67, axle, 37, direction, '#3c3e45');
                ring(x, -67, axle, 28, direction * 2, steelRim);
                ring(x, -67, axle, 13, direction * 3, '#d0c6b8');
                ring(x, -67, axle, 6, direction * 4, '#595759');
            }
        }

        const section = x => [[x, -23, -384], [x, -23, -79], [x, 202, -79], [x, 251, -126], [x, 245, -314], [x, 150, -379]];
        const a = section(left);
        const b = section(right);
        const sideProfile = isLeft ? a : b;
        face([a[3], b[3], b[4], a[4]], 'fill="' + cabin[0] + '" ' + frame);
        face(sideProfile, 'fill="' + cabin[1] + '" ' + frame);
        if (c >= 0) {
            face([a[1], b[1], b[2], a[2]], 'fill="' + cabin[2] + '" ' + frame);
            face([a[2], b[2], b[3], a[3]], 'fill="#a59889" ' + frame);
        } else {
            face([a[5], b[5], b[4], a[4]], 'fill="#3e5969" ' + frame);
            face([a[0], b[0], b[5], a[5]], 'fill="' + cabin[3] + '" ' + frame);
        }

        const glass = 'fill="#425f70" stroke="#262f39" stroke-width="1.22"';
        const at = (points) => points.map(([y, z]) => [sidePanel, y, z]);
        const detail = (points, attrs) => polygon(at(points), attrs);
        let trim = detail([[162, -356], [225, -311], [225, -249], [145, -249]], glass);
        trim += detail([[147, -243], [225, -243], [225, -221], [148, -224]], glass);
        trim += detail([[209, -300], [218, -293], [218, -261], [212, -265]], 'fill="#97b1b8" fill-opacity=".72"');
        trim += detail([[7, -348], [145, -351], [143, -216], [7, -216]], 'fill="none" stroke="#75675d" stroke-width="1.05"');
        trim += detail([[12, -211], [158, -211], [157, -104], [12, -106]], 'fill="#9b887b" stroke="#75675d" stroke-width="1"');
        trim += detail([[181, -199], [203, -199], [207, -116], [183, -121]], 'fill="#998779" stroke="#776c65" stroke-width=".8"');
        trim += detail([[-14, -377], [-14, -93], [2, -93], [2, -377]], 'fill="#494951" stroke="#d4b8a2" stroke-width=".9"');
        trim += detail([[-20, -235], [-30, -229], [-30, -165], [-20, -160]], 'fill="#c1b6a8" stroke="#4f4a50" stroke-width=".85"');
        trim += detail([[-28, -232], [-40, -228], [-40, -167], [-28, -163]], 'fill="#a9a09a" stroke="#4f4a50" stroke-width=".85"');
        trim += line([sidePanel, 91, -253], [sidePanel, 91, -231], 'stroke="#f4dcc7" stroke-width="2.05" stroke-linecap="round"');
        trim += line([sidePanel, 147, -346], [side + direction * 24, 154, -350], 'stroke="#30323d" stroke-width="2.1"');
        trim += polygon([[side + direction * 25, 143, -356], [side + direction * 25, 143, -342],
            [side + direction * 25, 180, -342], [side + direction * 25, 180, -356]], 'fill="#39434d" stroke="#a1a0a0" stroke-width="1.05"');
        trim += detail([[29, -220], [43, -220], [43, -188], [29, -188]], 'fill="#e99f63" stroke="#c47938" stroke-width=".8"');
        if (c < 0) {
            const front = (y, z) => [[28, y, z], [width - 28, y, z]];
            trim += polygon([...front(31, -389), ...front(112, -383).reverse()],
                'fill="#333945" stroke="#cab9a8" stroke-width="1.25"');
            for (const y of [45, 59, 73, 87, 101]) {
                trim += line(...front(y, -391 + (y - 31) * .071), 'stroke="#909391" stroke-width="1.05"');
            }
            trim += line([width / 2, 154, -381], [width / 2, 242, -318], 'stroke="#282e39" stroke-width="1.4"');
            for (const x of [13, width - 48]) {
                trim += polygon([[x, 14, -388], [x + 35, 14, -388], [x + 35, 32, -387], [x, 32, -387]],
                    'fill="#fff1d2" stroke="#af9273" stroke-width="1"');
            }
        }
        return trim;
    }

    function trailer(draw, gear, [width, height, depth], items) {
        const { polygon, line, s } = draw;
        const { block, ring } = gear;
        const near = s >= 0 ? width : 0;
        const far = width - near;
        const roofStrip = mix(far, near, .17);
        const floor = [[0, 0, 0], [width, 0, 0], [width, 0, depth], [0, 0, depth]];
        let base = polygon([[far, 0, 0], [far, 0, depth], [far, height, depth], [far, height, 0]],
            'fill="#566373" fill-opacity=".30" stroke="#bbc4c5" stroke-opacity=".66" stroke-width="1.3"');
        for (const z of [0, depth * .25, depth * .5, depth * .75, depth]) {
            base += line([far, 0, z], [far, height, z], 'stroke="#c7d0cd" stroke-opacity=".44" stroke-width="1.5"');
        }
        base += polygon([[0, 0, 0], [width, 0, 0], [width, height, 0], [0, height, 0]],
            'fill="#647580" fill-opacity=".43" stroke="#bac4c0" stroke-opacity=".74" stroke-width="1.3"');
        base += polygon([[far, height, 0], [roofStrip, height, 0], [roofStrip, height, depth], [far, height, depth]],
            'fill="#bec7c5" fill-opacity=".22" stroke="#d4d7cc" stroke-opacity=".6" stroke-width="1.15"');
        for (let z = 78; z < depth - 50; z += 122) {
            base += line([far, 9, z], [far, height - 23, z], 'stroke="#8b9b9f" stroke-opacity=".48" stroke-width="1.6"');
        }
        base += line([far, height - 20, 2], [far, height - 20, depth - 2],
            'stroke="#c7d0cd" stroke-opacity=".62" stroke-width="2.05"');
        base += polygon(floor, 'fill="#998879" stroke="#cfb294" stroke-width="1.5"');
        for (let z = 0; z < depth; z += 68) {
            base += line([0, .1, z], [width, .1, z], 'stroke="#594f48" stroke-opacity=".55" stroke-width=".8"');
        }
        for (const x of [24, width / 2, width - 24]) {
            base += line([x, .2, 0], [x, .2, depth], 'stroke="#e7d8b8" stroke-opacity=".34" stroke-width=".8" stroke-dasharray="5 6"');
        }
        for (const item of items) {
            const [x, y, z] = item.position;
            if (y > 0) continue;
            const [w, , d] = item.size;
            base += polygon([[x, .7, z], [x + w, .7, z], [x + w, .7, z + d], [x, .7, z + d]],
                'fill="#f3cb9530" stroke="#ffe0a6" stroke-opacity=".68" stroke-width="1.05" stroke-dasharray="3 4"');
        }
        const sill = [[near, -28, 0], [near, -28, depth], [near, 0, depth], [near, 0, 0]];
        base += polygon(sill, 'fill="#554756" stroke="#b69a98" stroke-width="1.8"');
        for (let z = 34; z < depth - 12; z += 103) {
            base += line([near, -11, z], [near, -11, z + 27], 'stroke="#f0bd83" stroke-width="2" stroke-linecap="round"');
        }
        for (const x of [8, width - 8]) {
            base += line([x, -.2, 23], [x, -.2, depth - 24], 'stroke="#d8ae8a" stroke-opacity=".65" stroke-width="1.2" stroke-dasharray="2 7"');
        }
        for (const x of [11, width - 31]) {
            base += polygon([[x, -25, depth + 2], [x + 20, -25, depth + 2], [x + 20, -9, depth + 2], [x, -9, depth + 2]],
                'fill="#443847" stroke="#c7a498" stroke-width="1"');
            base += line([x + 3, -17, depth + 3], [x + 17, -17, depth + 3], 'stroke="#fa865e" stroke-width="2.9" stroke-linecap="round"');
        }
        const axleCenter = depth - 266;
        for (const axle of [axleCenter - 131, axleCenter, axleCenter + 131]) {
            for (const x of [14, width - 14]) {
                ring(x, -67, axle, 52, 0, '#222634');
                ring(x, -67, axle, 32, s < 0 ? -1 : 1, '#505866');
                ring(x, -67, axle, 18, s < 0 ? -2 : 2, '#aca79e');
                ring(x, -67, axle, 7, s < 0 ? -3 : 3, '#4f515b');
            }
        }
        for (const x of [26, width - 35]) block([x, -111, 240], [10, 84, 16], steel);
        block([3, -102, depth - 9], [width - 6, 9, 12], steel);
        base += polygon([[0, -22, depth], [width, -22, depth], [width, 4, depth], [0, 4, depth]],
            'fill="#534852" stroke="#c5a998" stroke-width="1.5"');
        const portal = [[0, 0, depth], [0, height, depth], [width, height, depth], [width, 0, depth]];
        const front = `<polyline points="${draw.points(portal)}" fill="none" stroke="#deccc2" stroke-opacity=".75" stroke-width="2.15"/>` +
            line([near, height, 0], [near, height, depth], 'stroke="#d4c6bf" stroke-opacity=".56" stroke-width="1.1" stroke-dasharray="6 6"') +
            line([near, 0, 0], [near, height, 0], 'stroke="#d4c6bf" stroke-opacity=".5" stroke-width="1.1" stroke-dasharray="6 6"') +
            line([0, height, 0], [width, height, 0], 'stroke="#d4c6bf" stroke-opacity=".52" stroke-width="1.1"') +
            line([16, -14, depth + 2], [33, -14, depth + 2], 'stroke="#ff9a76" stroke-width="2.8" stroke-linecap="round"') +
            line([width - 33, -14, depth + 2], [width - 16, -14, depth + 2], 'stroke="#ff9a76" stroke-width="2.8" stroke-linecap="round"');
        return {base, front};
    }

    function pallet(draw, item, position, selected) {
        const { block, s, c } = draw;
        const [x, y, z] = position;
        const [width, height, length] = item.size;
        const index = Number(item.id.replace(/\D/g, '')) || item.id.charCodeAt(0) - 64;
        const color = (item.row ?? index) * 2 + (item.lane ?? 0) * 3;
        const shade = (item.support ? upperPalettes : deckPalettes)[color % deckPalettes.length];
        const edge = typeof selected === 'string' ? selected : selected ? '#ffebc1' : '#2c303c';
        const nearX = s < 0 ? x - .2 : x + width + .2;
        const nearZ = c < 0 ? z - .2 : z + length + .2;
        const dark = 'fill="#694b39" stroke="#382d2e" stroke-width=".34"';
        block([x, y, z], [width, 2.2, length], wood);
        block([x, y + 12.1, z], [width, 2.3, length], wood);
        for (const fraction of [0, .45, .90]) {
            const left = x + width * fraction;
            const back = z + length * fraction;
            draw.face([[nearX, y + 2.2, back], [nearX, y + 2.2, back + length * .1],
                [nearX, y + 12.1, back + length * .1], [nearX, y + 12.1, back]], dark);
            draw.face([[left, y + 2.2, nearZ], [left + width * .1, y + 2.2, nearZ],
                [left + width * .1, y + 12.1, nearZ], [left, y + 12.1, nearZ]], dark);
        }
        const boxX = x + .85;
        const boxZ = z + .85;
        const boxY = y + palletHeight;
        const boxW = width - 1.7;
        const boxD = length - 1.7;
        const top = y + height;
        const endX = boxX + boxW;
        const endZ = boxZ + boxD;
        const faceX = s < 0 ? boxX - .15 : endX + .15;
        const faceZ = c < 0 ? boxZ - .15 : endZ + .15;
        const cartons = height - palletHeight;
        block([boxX, boxY, boxZ], [boxW, cartons, boxD], shade, {edge});
        const seams = 'fill="none" stroke="#28303a" stroke-opacity=".5" stroke-width=".72"';
        const seamY = boxY + cartons * .54;
        draw.face([[boxX, seamY, faceZ], [endX, seamY, faceZ]], seams);
        draw.face([[faceX, seamY, boxZ], [faceX, seamY, endZ]], seams);
        const band = 'fill="none" stroke="#fff1d2" stroke-opacity=".45" stroke-width="1.25"';
        draw.face([[x + width * .49, top + .2, boxZ], [x + width * .49, top + .2, endZ]], band);
        draw.face([[x + width * .49, boxY, faceZ], [x + width * .49, top, faceZ]], band);
        const stickerY = boxY + cartons * .7;
        const stickerX = boxX + boxW * .64;
        draw.face([[stickerX, stickerY, faceZ], [stickerX + 16, stickerY, faceZ],
            [stickerX + 16, stickerY + 9, faceZ], [stickerX, stickerY + 9, faceZ]], 'fill="#fff4e7" fill-opacity=".85"');
    }

    const safeId = (item) => String(item.id).replace(/[^a-z0-9_-]/gi, '');

    function palletPacket(camera, item, position, selected, marker = 'data-pk-item', pose) {
        const draw = pose?.yaw ? turnedDrawing(camera, [], [pose.x, pose.z], pose.yaw, 1) : drawing(camera);
        const [x, y, z] = position;
        const [width, , length] = item.size;
        pallet(draw, item, position, selected);
        const depth = draw.project([x + width / 2, y + 2, z + length / 2])[2];
        return {
            depth,
            markup: '<g ' + marker + '="' + safeId(item) + '">' + paint(draw) + '</g>',
        };
    }

    function forklift(draw, { x, z, lift }, colors) {
        const { block, ring, face, s } = draw;
        const mastZ = z - 83;
        for (const [offset, radius] of [[-60, 25], [58, 18]]) {
            for (const flank of [-49, 49]) {
                ring(x + flank, radius, z + offset, radius, 0, '#202532');
                ring(x + flank, radius, z + offset, radius * .55, s < 0 ? -1 : 1, '#727980');
                ring(x + flank, radius, z + offset, radius * .19, s < 0 ? -2 : 2, '#d6c9b9');
            }
        }
        block([x - 47, 21, z - 79], [94, 27, 165], colors);
        block([x - 45, 37, z + 14], [90, 43, 74], colors);
        block([x - 41, 49, z - 78], [82, 27, 28], colors);
        block([x - 21, 68, z + 4], [42, 12, 31], steel);
        block([x - 22, 75, z + 28], [44, 35, 7], steel);
        block([x + 3, 60, z - 40], [12, 36, 11], steel);
        block([x - 5, 95, z - 49], [30, 5, 23], steel);
        for (const side of [-40, 35]) {
            block([x + side, 49, z - 45], [5, 129, 5], steel);
            block([x + side, 78, z + 45], [5, 101, 5], steel);
            block([x + side, 35, mastZ - 4], [7, 153, 10], steel);
            block([x + side + 5, lift + 6, mastZ - 16], [6, 70, 9], steel);
        }
        block([x - 45, 176, z - 51], [90, 7, 106], steel);
        block([x - 28, 184, z - 39], [56, 3, 86], steel);
        block([x - 44, lift + 11, mastZ - 15], [88, 8, 11], steel);
        for (const side of [-29, 19]) {
            block([x + side, lift + 4, mastZ - 108], [10, 4, 101], ['#b4bcc0', '#8a909a', '#5a6270', '#6a6e78']);
        }
        for (const offset of [-30, 22]) {
            face([[x + offset, 66, z + 89], [x + offset + 8, 66, z + 89], [x + offset + 8, 72, z + 89], [x + offset, 72, z + 89]],
                'fill="#ff9b73" stroke="#57373d" stroke-width=".75"');
        }
        block([x + 29, 184, z + 33], [8, 9, 8], ['#ffe9a7', '#f4b658', '#b86b3d', '#db844c']);
    }

    function dimensions(draw, width, depth) {
        const outside = draw.s >= 0 ? width + 53 : -53;
        const start = [outside, -36, 13];
        const end = [outside, -36, depth - 13];
        const rearStart = [2, 18, depth + 42];
        const rearEnd = [width - 2, 18, depth + 42];
        function measure(a, b, value) {
            const [x, y] = draw.project(a.map((v, i) => (v + b[i]) / 2));
            const attrs = 'stroke="#edc692" stroke-width="1.05" stroke-opacity=".83" marker-start="url(#pk-truck-measure)" marker-end="url(#pk-truck-measure)"';
            return draw.line(a, b, attrs) + `<rect x="${fmt(x - 25)}" y="${fmt(y - 9)}" width="50" height="17" rx="4" fill="#252330" fill-opacity=".97"/>
                <text x="${fmt(x)}" y="${fmt(y + 2.7)}" fill="#ffe1b3" text-anchor="middle" font-size="9.5" font-weight="750">${number.format(value / 100)} m</text>`;
        }
        return measure(start, end, depth) + measure(rearStart, rearEnd, width);
    }

    const light = `<defs>
        <radialGradient id="pk-truck-yard" cx="52%" cy="39%" r="70%"><stop stop-color="#564750"/><stop offset="100%" stop-color="#251b22"/></radialGradient>
        <linearGradient id="pk-dock-fade" x2="0" y2="1"><stop stop-color="#000"/><stop offset=".18" stop-color="#fff"/><stop offset=".84" stop-color="#fff"/><stop offset="1" stop-color="#000"/></linearGradient>
        <mask id="pk-dock-background" x="0" y="0" width="864" height="500" maskUnits="userSpaceOnUse"><rect width="864" height="500" fill="url(#pk-dock-fade)"/></mask>
        <marker id="pk-truck-measure" viewBox="0 0 6 6" markerWidth="7" markerHeight="7" refX="3" refY="3" orient="auto-start-reverse"><path d="M5 1 1 3l4 2" fill="none" stroke="#edc692" stroke-width="1"/></marker>
        <pattern id="pk-truck-marking" patternUnits="userSpaceOnUse" width="22" height="22"><path d="M22 0H0V22" fill="none" stroke="#f2d3b6" stroke-opacity=".065"/></pattern>
    </defs>`;
    const paint = ({surfaces}) => paintSurfaces(surfaces);
    const paintSurfaces = surfaces => surfaces.sort((a, b) => a.depth - b.depth).map(({markup}) => markup).join('');
    const idleViews = new WeakMap();

    function idleView(fixture, angle) {
        const previous = idleViews.get(fixture);
        if (previous?.angle === angle) return previous;
        const [width, , depth] = fixture.bin.size;
        const yardPlan = yard(width, depth, fixture.items);
        const camera = cameraFor(fixture.bin.size, angle, yardPlan);
        const draw = drawing(camera);
        const gear = drawing(camera);
        const trailerDrawing = trailer(draw, gear, fixture.bin.size, fixture.items);
        const cabTrim = tractor(draw, gear, width);
        const view = {
            angle, camera, draw, yard: yardPlan, palletPackets: new Map(),
            stages: fixture.items.map((item, index) =>
                palletPacket(camera, item, yardPlan.slots[index].position, false, 'data-pk-staged')),
            indexById: new Map(fixture.items.map((item, index) => [item.id, index])),
            underlay: paint(gear) + dock(draw, width, depth, yardPlan) + trailerDrawing.base + paint(draw),
            overlay: cabTrim + trailerDrawing.front,
            dimensions: dimensions(draw, width, depth),
        };
        view.parked = yardPlan.homes.map((home, index) => forkliftPacket(camera, home, index));
        idleViews.set(fixture, view);
        return view;
    }

    function forkliftPacket(camera, pose, index, item) {
        const surfaces = [];
        const draw = turnedDrawing(camera, surfaces, [pose.x, pose.z], pose.yaw, .77);
        forklift(draw, pose, index === 0 ? amber : teal);
        const mark = index + 1;
        const label = item ? ' data-pk-driver-pallet="' + safeId(item) + '"' : '';
        return {
            depth: camera.project([pose.x, 0, pose.z - 61])[2],
            markup: '<g data-pk-truck-forklift="' + mark + '" data-pk-forklift="' + mark +
                '" data-pk-driver-state="' + pose.state + '"' + label + '>' + paint(draw) + '</g>',
        };
    }

    function traffic(view, items, index, progress, depth) {
        if (index < 0) return {vehicles: view.parked, carried: new Map()};
        const {homes, slots} = view.yard;
        const current = items[index];
        const driver = index % 2;
        const first = index === 0;
        const active = loadingPosition(current, progress, depth, homes[driver], first, slots[index]);
        const vehicles = [...view.parked];
        const carried = new Map();
        if (active.forklift.state !== 'park') vehicles[driver] = forkliftPacket(view.camera, active.forklift, driver, current);
        if (active.pallet) carried.set(current.id, active.pallet);

        const next = index + 1;
        if (items[next] && progress >= .38) {
            const other = 1 - driver;
            const pickup = pickupPosition(items[next], slots[next], clamp((progress - .38) / .52), depth, homes[other]);
            vehicles[other] = forkliftPacket(view.camera, pickup.forklift, other, items[next]);
            if (pickup.pallet) carried.set(items[next].id, pickup.pallet);
        }
        return {vehicles, carried};
    }

    window.InsightfullyPackingTruck = (fixture, placed, angle, selected, motion = {}) => {
        const [, , depth] = fixture.bin.size;
        const progress = clamp(motion.progress ?? 1);
        const view = idleView(fixture, angle);
        const {camera, draw, indexById} = view;
        const placeIds = new Set(placed.map(item => item.id));
        const active = placeIds.has(motion.item) ? (indexById.get(motion.item) ?? -1) : -1;
        const {vehicles, carried} = traffic(view, fixture.items, active, progress, depth);
        const packets = [...vehicles];
        for (const [index, item] of fixture.items.entries()) {
            const underway = carried.get(item.id);
            const seated = placeIds.has(item.id) && (index !== active || progress >= seatedAt);
            const highlight = selected === item.id;
            if (underway) {
                packets.push(palletPacket(camera, item, underway.position, highlight, 'data-pk-carried', underway.pose));
            } else if (seated) {
                const key = item.id + (highlight ? ':selected' : '');
                if (!view.palletPackets.has(key)) view.palletPackets.set(key, palletPacket(camera, item, item.position, highlight));
                packets.push(view.palletPackets.get(key));
            } else if (highlight) {
                packets.push(palletPacket(camera, item, view.yard.slots[index].position, highlight, 'data-pk-staged'));
            } else {
                packets.push(view.stages[index]);
            }
        }
        let route = '';
        if (active >= 0 && progress >= .23 && progress < seatedAt) {
            const item = fixture.items[active];
            const [x, y, z] = item.position;
            const [width, , length] = item.size;
            const lane = x + width / 2;
            const zCenter = z + length / 2;
            const opacity = .55 * blend(progress, .23, .42) * (1 - blend(progress, .69, seatedAt));
            route = draw.line([lane, 1.1, depth + 230], [lane, 1.1, zCenter],
                'data-pk-route="" stroke="#ffe2a6" stroke-width="1.6" stroke-opacity="' + opacity + '" stroke-dasharray="6 6"');
            const plane = y + 1;
            const target = [[x, plane, z], [x + width, plane, z], [x + width, plane, z + length], [x, plane, z + length]];
            packets.push({
                depth: camera.project([lane, y + 2.5, zCenter])[2],
                markup: draw.polygon(target, 'fill="#f7c476" fill-opacity="' + opacity * .24 +
                    '" stroke="#ffe6aa" stroke-opacity="' + opacity + '" stroke-width="1.3" stroke-dasharray="5 3"'),
            });
        }
        return '<g data-pk-container="truck" font-family="Manrope, system-ui, sans-serif" stroke-linejoin="round">' +
            light + '<g mask="url(#pk-dock-background)"><rect width="864" height="500" fill="url(#pk-truck-yard)"/><rect width="864" height="500" fill="url(#pk-truck-marking)"/></g>' +
            view.underlay + route + paintSurfaces(packets) + view.overlay + view.dimensions + '</g>';
    };


    const teamIdleViews = new WeakMap();
    const teamRoad = (width, side, driver) => side ? width + 97 + 148 * driver : -97 - 148 * driver;
    const parkedPose = (x, z, side) => ({x, z, side, lift: 0, yaw: 0, state: 'park'});

    function teamYard(width, depth, inventory) {
        const rows = 6;
        const columns = Math.ceil(inventory.length / (2 * rows));
        const sideDepth = 3240;
        const cross = depth + 3140;
        const edge = 420 + (columns - 1) * 160 + 91;
        const homes = [0, 1].map(driver => parkedPose(teamRoad(width, driver, driver),
            depth + 180 + driver * 35, driver));
        const slots = inventory.map((item, index) => {
            const side = index % 2;
            const palletIndex = Math.floor(index / 2);
            const column = Math.floor(palletIndex / rows);
            const row = palletIndex % rows;
            const [w, , length] = item.size;
            const lateral = 420 + column * 160;
            const x = side ? width + lateral : -lateral;
            const z = depth + 2730 - row * 460;
            return {x, z, aisle: z + 285, side, position: [x - w / 2, 0, z - length / 2]};
        });
        return {edge, sideDepth, cross, homes, slots, parallel: true};
    }

    function teamInventory(fixture, order) {
        const byId = new Map(fixture.items.map(item => [item.id, item]));
        const specified = [...new Set(order)].filter(id => byId.has(id));
        const known = new Set(specified);
        const ids = [...specified, ...fixture.items.map(item => item.id).filter(id => !known.has(id))];
        return ids.map(id => {
            const item = byId.get(id);
            return {...item, size: item.originalSize ?? item.size};
        });
    }

    function teamView(fixture, angle, order) {
        const previous = teamIdleViews.get(fixture);
        if (previous?.angle === angle && previous.order === order) return previous;
        const [width, , depth] = fixture.bin.size;
        const inventory = teamInventory(fixture, order);
        const yardPlan = teamYard(width, depth, inventory);
        const camera = cameraFor(fixture.bin.size, angle, yardPlan);
        const draw = drawing(camera);
        const gear = drawing(camera);
        const trailerDrawing = trailer(draw, gear, fixture.bin.size, []);
        const cabTrim = tractor(draw, gear, width);
        const staging = new Map(inventory.map((item, index) => {
            const slot = yardPlan.slots[index];
            return [item.id, {item, slot, packet: palletPacket(camera, item, slot.position, false, 'data-pk-staged')}];
        }));
        const view = {
            angle, order, camera, draw, yard: yardPlan, staging, seatedPackets: new Map(),
            underlay: paint(gear) + dock(draw, width, depth, yardPlan) + trailerDrawing.base + paint(draw),
            overlay: cabTrim + trailerDrawing.front,
            parked: yardPlan.homes.map((home, index) => forkliftPacket(camera, home, index)),
        };
        teamIdleViews.set(fixture, view);
        return view;
    }

    function makeTrack(points) {
        const legs = [];
        let total = 0;
        points.slice(1).forEach((next, index) => {
            const from = points[index];
            const length = Math.hypot(next.x - from.x, next.z - from.z)
                + Math.abs(next.yaw - from.yaw) * 56 + Math.abs(next.lift - from.lift) * 3;
            if (length > 0) {
                legs.push({from, next, start: total, length});
                total += length;
            }
        });
        return progress => {
            if (progress === 1 || !legs.length) return points.at(-1);
            const at = progress * total;
            const {from, next, start, length} = legs.find(leg => at < leg.start + leg.length) ?? legs.at(-1);
            const ease = blend(at, start, start + length);
            return {...from, x: mix(from.x, next.x, ease), z: mix(from.z, next.z, ease),
                yaw: mix(from.yaw, next.yaw, ease), lift: mix(from.lift, next.lift, ease),
                state: next.lift > from.lift ? 'lift' : 'pickup'};
        };
    }

    function pickupRoute(item, slot, from, entry, yard, width) {
        const reach = 191 - item.size[2] * .25;
        const road = entry.x;
        const facing = slot.side ? Math.PI / 2 : -Math.PI / 2;
        const turn = Math.sign(road - from.x) * Math.PI / 2;
        const fromSide = from.side ?? Number(from.x > width / 2);
        const pickup = slot.z + reach;
        const point = (x, z, yaw = 0, lift = 0, carrying = false) => ({
            x, z, yaw, lift, carrying, side: slot.side, state: 'pickup',
        });
        const points = [{...from, carrying: false, state: 'pickup'}];
        if (fromSide !== slot.side) {
            points.push(
                point(from.x, yard.cross), point(from.x, yard.cross, turn),
                point(road, yard.cross, turn), point(road, yard.cross),
            );
        }
        points.push(
            point(road, slot.aisle), point(road, slot.aisle, facing),
            point(slot.x, slot.aisle, facing), point(slot.x, slot.aisle),
        );
        const approach = points.map(({x, z}) => ({x, z}));
        approach.push({x: slot.x, z: pickup});
        const approachDistance = approach.slice(1).reduce((sum, {x, z}, index) =>
            sum + Math.hypot(x - approach[index].x, z - approach[index].z), 0);
        points.push(
            point(slot.x, pickup, 0, 0, true), point(slot.x, pickup, 0, 12, true),
            point(slot.x, slot.aisle, 0, 12, true), point(slot.x, slot.aisle, facing, 12, true),
            point(road, slot.aisle, facing, 12, true), point(road, slot.aisle, 0, 12, true),
            {...entry, carrying: true},
        );
        const sample = makeTrack(points);
        return {
            approach, pickupDistance: approachDistance / 100, reach,
            sample(progress) {
                const forklift = sample(progress);
                return {forklift, pallet: forklift.carrying ? {...loaded(item, forklift, reach), item} : null};
            },
        };
    }

    function carryDuringTransfer(item, staging, pose, reach, rotationProgress) {
        if (rotationProgress === 1 || item.size[0] === staging.size[0]) {
            return {...loaded(item, pose, reach), item};
        }
        // Rotate around the pallet center before approaching the trailer.
        const [width, , depth] = staging.size;
        const x = pose.x + reach * Math.sin(pose.yaw);
        const z = pose.z - reach * Math.cos(pose.yaw);
        return {item: staging, position: [x - width / 2, pose.lift, z - depth / 2],
            pose: {...pose, x, z, yaw: pose.yaw + rotationProgress * Math.PI / 2}};
    }

    function teamLoading(item, staging, entry, exit, reach, depth, progress) {
        const [x, y, z] = item.position;
        const [width, , length] = item.size;
        const lane = x + width / 2;
        const seat = z + length / 2 + reach;
        const approach = seat + (y > 0 ? length + 8 : 42);
        const clear = seat + 124;
        // Finish turning before the forks pass the private holding pockets.
        const roadJoin = {...entry, z: depth + 945};
        const access = {x: lane, z: depth + 555};
        const pose = {x: lane, z: access.z, lift: 12, yaw: 0, side: entry.side, state: 'transfer'};
        if (progress < .19) {
            pose.x = entry.x;
            pose.z = mix(entry.z, roadJoin.z, blend(progress, 0, .19));
        } else if (progress < .38) {
            Object.assign(pose, dockApproach(blend(progress, .19, .38), roadJoin, access));
        } else if (progress < .58) {
            pose.z = mix(access.z, approach, blend(progress, .38, .58));
        } else if (progress < seatedAt) {
            pose.z = mix(approach, seat, blend(progress, .65, .71));
            pose.lift = mix(12, y + 9, blend(progress, .58, .65)) - 9 * blend(progress, .71, seatedAt);
            pose.state = y > 0 && progress < .65 ? 'lift' : 'place';
        } else if (progress < .82) {
            pose.z = mix(seat, clear, blend(progress, seatedAt, .82));
            pose.lift = y;
            pose.state = 'return';
        } else if (progress < .9) {
            pose.z = mix(clear, access.z, blend(progress, .82, .9));
            pose.lift = y * (1 - blend(progress, .82, .88));
            pose.state = 'return';
        } else if (progress < .95) {
            Object.assign(pose, dockApproach(1 - blend(progress, .9, .95), roadJoin, access));
            pose.lift = 0;
            pose.state = 'return';
        } else {
            pose.x = exit.x;
            pose.z = mix(roadJoin.z, exit.z, blend(progress, .95, 1));
            pose.lift = exit.lift;
            pose.state = progress === 1 ? 'park' : 'return';
        }
        const pallet = progress < seatedAt
            ? carryDuringTransfer(item, staging, pose, reach, blend(progress, .05, .18)) : null;
        return {forklift: pose, pallet};
    }

    window.InsightfullyPackingTruckTeamMotion = (fixture, order = []) => {
        const [width, , depth] = fixture.bin.size;
        const inventory = teamInventory(fixture, order);
        const yardPlan = teamYard(width, depth, inventory);
        const byId = new Map(inventory.map((item, index) => [item.id, {item, slot: yardPlan.slots[index]}]));
        return {
            initial: driver => yardPlan.homes[driver],
            route(move, from) {
                const staged = byId.get(move.id);
                if (!move.item) {
                    const stopped = {forklift: from, pallet: null};
                    return {entry: from, exit: from, pickupDistance: 0, approach: [], sample: () => stopped};
                }
                const road = teamRoad(width, staged.slot.side, move.driver);
                const entry = {...parkedPose(road, depth + 145 + 35 * move.driver, staged.slot.side),
                    lift: 12, state: 'waiting'};
                const exit = parkedPose(road, depth + 100 + 41 * move.driver
                    + Math.min(90, .06 * (depth - move.item.position[2])), staged.slot.side);
                const pickup = pickupRoute(staged.item, staged.slot, from, entry, yardPlan, width);
                return {
                    entry, exit, approach: pickup.approach, pickupDistance: pickup.pickupDistance,
                    sample(phase, elapsed) {
                        const progress = clamp(elapsed);
                        if (phase === 'pick') return pickup.sample(progress);
                        if (phase === 'hold') return pickup.sample(1);
                        if (phase === 'load') return teamLoading(move.item, staged.item, entry, exit,
                            pickup.reach, depth, progress);
                        return {forklift: exit, pallet: null};
                    },
                };
            },
        };
    };


    function teamSpot(draw, item, position, color, attrs, upcoming) {
        const [x, y, z] = position;
        const [w, , d] = item.size;
        const style = upcoming ? 'fill-opacity=".09" stroke-width="2.6" stroke-dasharray="6 4"'
            : 'fill-opacity=".16" stroke-width="3.4"';
        return draw.polygon([[x - 11, y + 2, z - 11], [x + w + 11, y + 2, z - 11],
            [x + w + 11, y + 2, z + d + 11], [x - 11, y + 2, z + d + 11]],
            'fill="' + color + '" stroke="' + color + '" ' + style + ' ' + attrs);
    }

    function stagingRoute(draw, pointsOnGround, color) {
        const points = draw.points(pointsOnGround.map(({x, z}) => [x, 1.4, z]));
        return '<polyline data-pk-team-route="" points="' + points + '" fill="none" stroke="' + color +
            '" stroke-opacity=".95" stroke-width="2.5" stroke-dasharray="8 6"/>';
    }

    window.InsightfullyPackingTruckTeam = (fixture, placed, angle, selected, team = {}) => {
        const [, , depth] = fixture.bin.size;
        const view = teamView(fixture, angle, team.order ?? []);
        const {camera, draw, staging} = view;
        const rejected = new Set(team.rejectedIds ?? []);
        const drivers = [...view.parked];
        const carried = new Map();
        const notes = new Map();
        let routes = '';
        (team.actors ?? []).forEach((actor, driver) => {
            const {move, phase} = actor;
            const sample = actor.pose ?? actor.route?.sample(phase, actor.progress ?? 0);
            if (!sample) return;
            const active = move ? staging.get(move.id) : null;
            drivers[driver] = forkliftPacket(camera, sample.forklift, driver, active?.item);
            if (!active) return;
            const accent = phase === 'reject' ? '#ffae8b' : driver ? '#96ebce' : '#ffe4a3';
            notes.set(move.id, accent);
            if (phase === 'reject') rejected.add(move.id);
            if (sample.pallet) carried.set(move.id, sample.pallet);
            if (phase === 'pick' && !sample.pallet && move.route?.approach) {
                routes += stagingRoute(draw, move.route.approach, accent);
            }
            if (phase === 'load' && sample.pallet) {
                const [x, y, z] = move.item.position;
                const [w, , d] = move.item.size;
                routes += draw.line([x + w / 2, 1.4, depth + 207], [x + w / 2, y + 1.4, z + d / 2],
                    'data-pk-team-route="" stroke="' + accent + '" stroke-width="2.25" stroke-opacity=".72" stroke-dasharray="8 6"');
            }
        });

        const packets = [...drivers];
        const loadedIds = new Map(placed.map(item => [item.id, item]));
        const inspected = loadedIds.get(selected);
        const supportId = inspected?.support === team.supportId && loadedIds.has(team.supportId)
            ? team.supportId : null;
        const supportColor = '#b8dffc';
        let rings = '';
        for (const [id, staged] of staging) {
            const upcoming = id === team.nextPickup && !notes.has(id);
            const highlight = (team.mode === 'optimized' && notes.get(id)) || id === selected;
            const isSupport = id === supportId;
            const blocked = rejected.has(id);
            const onForks = carried.get(id);
            const seated = loadedIds.get(id);
            const item = onForks?.item ?? seated ?? staged.item;
            const position = onForks?.position ?? seated?.position ?? staged.slot.position;
            if (onForks) {
                packets.push(palletPacket(camera, item, position, highlight, 'data-pk-carried', onForks.pose));
            } else if (seated) {
                const selection = isSupport ? supportColor : highlight;
                const key = [id, seated.position.join(','), seated.size.join(','), seated.support, selection].join('|');
                if (!view.seatedPackets.has(key)) view.seatedPackets.set(key, palletPacket(camera, seated, position, selection));
                packets.push(view.seatedPackets.get(key));
            } else if (blocked || highlight || upcoming) {
                const packet = palletPacket(camera, item, position, highlight || (upcoming ? '#b7efd9' : '#ffae8b'), 'data-pk-staged');
                if (blocked) {
                    packet.markup = packet.markup.replace('<g ', '<g data-pk-team-rejected="' + safeId(item) + '" ');
                }
                packets.push(packet);
            } else {
                packets.push(staged.packet);
            }
            if (!onForks && !seated && (highlight || blocked || upcoming)) {
                const accent = blocked ? '#ffae8b' : upcoming ? '#b7efd9' : (notes.get(id) ?? '#ffe4a3');
                const marker = (upcoming ? 'data-pk-team-next="' : 'data-pk-team-spotlight="') + safeId(item) + '"';
                rings += teamSpot(draw, item, position, accent, marker, upcoming);
            }
        }
        const suffix = String(team.viewId ?? team.mode ?? 'plan').replace(/[^a-z0-9_-]/gi, '') || 'plan';
        const scope = markup => markup.replace(/pk-(?:truck-yard|dock-fade|dock-background|truck-measure|truck-marking)/g,
            key => key + '-team-' + suffix);
        const background = scope(light + '<g mask="url(#pk-dock-background)"><rect width="864" height="500" ' +
            'fill="url(#pk-truck-yard)"/><rect width="864" height="500" fill="url(#pk-truck-marking)"/></g>');
        return '<g data-pk-team-truck="' + suffix + '" font-family="Manrope, system-ui, sans-serif" stroke-linejoin="round">' +
            background + view.underlay + routes + rings + paintSurfaces(packets) + view.overlay + '</g>';
    };

})();
