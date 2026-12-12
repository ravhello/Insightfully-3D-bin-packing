(() => {
    'use strict';

    const strategies = ['fifo', 'optimized'];
    const seat = .75;
    const clamp = (value) => Math.min(1, Math.max(0, value));
    const delayStep = 24;
    const collisionStep = 4;
    const translate = window.InsightfullyI18n?.text ?? ((text, values = {}) =>
        text.replace(/\{(\w+)\}/g, (token, key) => values[key] ?? token));
    const distance = new Intl.NumberFormat(window.InsightfullyI18n?.locale, { maximumFractionDigits: 1 });
    const signedDistance = new Intl.NumberFormat(window.InsightfullyI18n?.locale, {
        maximumFractionDigits: 1, signDisplay: 'exceptZero',
    });

    function actorAt(job, elapsed) {
        if (job.rejected) return job.route.sample('reject', 0);
        if (elapsed < job.readyAt) {
            return job.route.sample('pick', clamp((elapsed - job.pickAt) / job.pickDuration));
        }
        if (elapsed < job.at) return job.route.sample('hold', 1);
        return job.route.sample('load', clamp((elapsed - job.at) / job.duration));
    }

    function workerAt(jobs, initial, elapsed) {
        const job = jobs.findLast((entry) => entry.pickAt <= elapsed);
        if (!job) return {pose: {forklift: initial}};
        if (elapsed >= job.endAt) return {pose: {forklift: job.route.exit}};
        const phase = job.rejected ? 'reject' : elapsed < job.readyAt ? 'pick' : elapsed < job.at ? 'hold' : 'load';
        return {move: job, phase, pose: actorAt(job, elapsed)};
    }

    function footprint({forklift, pallet}) {
        const {x, z, yaw = 0} = forklift;
        const across = [Math.cos(yaw), Math.sin(yaw)];
        const along = [-across[1], across[0]];
        const hull = (centre, wide, long, axisX = across, axisZ = along) =>
            ({centre, axes: [axisX, axisZ], half: [wide, long]});
        const body = hull([x - 6 * along[0], z - 6 * along[1]], 55, 101);
        const forks = hull([x - 137 * along[0], z - 137 * along[1]], 34, 55);
        if (!pallet) return [body, forks];
        const [wide, , long] = pallet.item.size;
        const [px, , pz] = pallet.position;
        const pivot = pallet.pose ?? {x: px, z: pz, yaw: 0};
        const turn = pivot.yaw ?? 0;
        const cargoX = [Math.cos(turn), Math.sin(turn)];
        const cargoZ = [-cargoX[1], cargoX[0]];
        const dx = px + wide / 2 - pivot.x;
        const dz = pz + long / 2 - pivot.z;
        const center = [pivot.x + dx * cargoX[0] + dz * cargoZ[0], pivot.z + dx * cargoX[1] + dz * cargoZ[1]];
        return [body, forks, hull(center, wide / 2 + 5, long / 2 + 5, cargoX, cargoZ)];
    }

    function contact(a, b) {
        const offset = [a.centre[0] - b.centre[0], a.centre[1] - b.centre[1]];
        const dot = (u, v) => u[0] * v[0] + u[1] * v[1];
        return [...a.axes, ...b.axes].every((axis) => {
            const radius = (box) => box.axes.reduce((sum, direction, i) =>
                sum + Math.abs(dot(axis, direction)) * box.half[i], 0);
            return Math.abs(dot(axis, offset)) <= radius(a) + radius(b) + 10;
        });
    }

    function clearPath(job, otherJobs, otherInitial) {
        const end = Math.max(job.endAt, otherJobs.at(-1)?.endAt ?? 0);
        const clearAt = (time) => {
            const current = time < job.endAt ? actorAt(job, time) : {forklift: job.route.exit};
            const other = workerAt(otherJobs, otherInitial, time).pose;
            if (Math.hypot(current.forklift.x - other.forklift.x, current.forklift.z - other.forklift.z) > 540) return true;
            const otherHull = footprint(other);
            return footprint(current).every((part) => otherHull.every((peer) => !contact(part, peer)));
        };
        for (let time = job.pickAt; time < end; time += collisionStep) if (!clearAt(time)) return false;
        return clearAt(end);
    }

    function schedule(moves, trailerDepth, motion) {
        const initial = [motion.initial(0), motion.initial(1)];
        const workers = [[], []];
        let gateFree = 0;
        const jobs = moves.map((move, ordinal) => {
            const own = workers[move.driver];
            const peer = workers[1 - move.driver];
            const previous = own.at(-1);
            const from = previous?.route.exit ?? initial[move.driver];
            const route = motion.route(move, from, ordinal);
            const rejected = !move.item;
            const travel = rejected ? 0 : trailerDepth - move.item.position[2];
            const pickupDistance = route.pickupDistance ?? move.pickupDistance;
            const pickDuration = rejected ? 0 : Math.round(270 + pickupDistance * 37 + (ordinal < 2 ? 110 : 0));
            const duration = rejected ? 370 : Math.round(620 + travel * .34 + (move.item.support ? 170 : 0));
            const earliest = Math.max(previous?.endAt ?? 0, rejected ? gateFree : 0);
            const latest = Math.max(earliest, gateFree, peer.at(-1)?.endAt ?? 0) + 2 * delayStep;
            // Pickup may overlap the peer's route. Only trailer access follows placement order.
            for (let pickAt = earliest; pickAt <= latest; pickAt += delayStep) {
                const readyAt = pickAt + pickDuration;
                const at = Math.max(gateFree, readyAt);
                const job = {...move, route, rejected, pickupDistance, pickDuration, pickAt, readyAt, at, duration, endAt: at + duration};
                if (!clearPath(job, peer, initial[1 - move.driver])) continue;
                gateFree = job.endAt;
                own.push(job);
                return job;
            }
            throw new Error('No clear forklift route for ' + move.id);
        });
        return {initial, workers, jobs, end: gateFree};
    }

    function evaluatePlan(plan, elapsed) {
        const actors = plan.workers.map((jobs, driver) => workerAt(jobs, plan.initial[driver], elapsed));
        const resolved = plan.jobs.filter((job) => elapsed >= job.at + job.duration * seat);
        const placed = resolved.filter((job) => !job.rejected).map((job) => job.item);
        const rejectedIds = resolved.filter((job) => job.rejected).map((job) => job.id);
        const latest = resolved.reduce((last, job) => {
            if (job.rejected) return last;
            return !last || job.at + job.duration * seat > last.at + last.duration * seat ? job : last;
        }, null);
        return {actors, placed, rejectedIds, latest: latest?.item, finished: elapsed >= plan.end};
    }

    window.InsightfullyPackingRace = function createPackingRace(root, truck) {
        const replay = truck.parallelReplay;
        const renderTeam = window.InsightfullyPackingTruckTeam;
        const teamMotion = window.InsightfullyPackingTruckTeamMotion;
        const stage = root.querySelector('[data-pk-race]');
        const readings = root.querySelector('[data-pk-race-side]');
        if (!replay?.plans || !renderTeam || !teamMotion || !stage || !readings) return null;

        const [width, , depth] = truck.bin.size;
        const center = width / 2;
        const motion = teamMotion(truck, replay.order);
        const plans = Object.fromEntries(strategies.map((key) => [key, schedule(replay.plans[key], depth, motion)]));
        const orderedPickups = plans.optimized.jobs.filter((job) => !job.rejected)
            .sort((a, b) => a.pickAt - b.pickAt);
        const completion = Math.max(...strategies.map((key) => plans[key].end));
        const elements = Object.fromEntries(strategies.map((key) => [key, {
            scene: stage.querySelector('[data-pk-race-scene="' + key + '"]'),
            count: stage.querySelector('[data-pk-race-count="' + key + '"]'),
            current: stage.querySelector('[data-pk-race-current="' + key + '"]'),
            loaded: readings.querySelector('[data-pk-race-loaded="' + key + '"]'),
        }]));
        const left = readings.querySelector('[data-pk-race-left]');
        const choice = readings.querySelector('[data-pk-race-choice]');
        const centerGauges = Array.from(root.querySelectorAll('[data-pk-cog]'), (gauge) => {
            text(gauge.querySelector('[data-pk-cog-min]'), formatSigned(-center));
            text(gauge.querySelector('[data-pk-cog-max]'), formatSigned(center));
            return { gauge, value: gauge.querySelector('[data-pk-cog-value]') };
        });
        const expand = stage.querySelector('[data-pk-race-expand]');
        const back = stage.querySelector('[data-pk-race-back]');
        const comparisonLabel = stage.getAttribute('aria-label');
        let visible = false;
        let focused = false;
        let lastCenterX = null;

        function text(element, value) {
            const copy = String(value);
            if (element.textContent !== copy) element.textContent = copy;
        }

        function formatSigned(value) {
            return signedDistance.format(value).replace('-', '−');
        }

        function updateCenterOfMass(placed, mass) {
            const centerX = mass ? placed.reduce((sum, item) =>
                sum + (item.position[0] + item.size[0] / 2) * item.weight, 0) / mass : null;
            if (centerX === lastCenterX) return;
            lastCenterX = centerX;
            const ready = centerX !== null;
            for (const {gauge, value} of centerGauges) {
                gauge.toggleAttribute('data-pk-cog-ready', ready);
                if (ready) gauge.style.setProperty('--pk-cog-position', `${clamp(centerX / width) * 100}%`);
                else gauge.style.removeProperty('--pk-cog-position');
                text(value, ready ? formatSigned(centerX - center) : '—');
            }
        }

        function show(active) {
            if (visible === active) return;
            visible = active;
            stage.hidden = !active;
            readings.hidden = !active;
            if (active) root.dataset.packingRace = 'true';
            else {
                setFocus(false);
                delete root.dataset.packingRace;
            }
        }

        function setFocus(value) {
            if (value === focused || (value && !visible) || !expand || !back) return null;
            focused = value;
            if (focused) root.dataset.packingFocus = 'optimized';
            else delete root.dataset.packingFocus;
            expand.hidden = focused;
            expand.setAttribute('aria-expanded', String(focused));
            back.hidden = !focused;
            stage.setAttribute('aria-label', focused ? translate('Sequenza ottimizzata') : comparisonLabel);
            return focused ? back : expand;
        }

        function draw(elapsed, angle, selected, supportId) {
            let optimized;
            for (const key of strategies) {
                // The compact lane catches up to the shared replay time when reopened.
                if (focused && key === 'fifo') continue;
                const state = evaluatePlan(plans[key], elapsed);
                const lane = elements[key];
                const { actors, placed, rejectedIds } = state;
                const active = actors.filter((actor) => actor.move);
                const nextPickup = key === 'optimized' && !active.some(({phase, pose}) => phase === 'pick' && !pose.pallet)
                    ? orderedPickups.find((job) => job.pickAt > elapsed)?.id : undefined;
                lane.scene.innerHTML = renderTeam(truck, placed, angle,
                    key === 'optimized' ? selected : null, {
                        order: replay.order,
                        mode: key,
                        viewId: 'race-' + key,
                        actors,
                        rejectedIds,
                        nextPickup,
                        supportId: focused ? supportId : undefined,
                    });
                text(lane.count, placed.length + ' / ' + replay.order.length);
                text(lane.loaded, placed.length);
                lane.current.dataset.state = active.some(({move}) => move.rejected) ? 'blocked' : active.length ? 'active' : '';
                const line = active.map(({move}) => move.rejected
                    ? translate('{id} resta in banchina', {id: move.id})
                    : translate('Muletto {number} · {id}', {number: move.driver + 1, id: move.id})).join('  ·  ') ||
                    (state.finished ? translate('Carico concluso') : translate('Pallet pronti in banchina'));
                text(lane.current, line);
                if (key === 'fifo') text(left, rejectedIds.length);
                else optimized = state;
            }
            const operation = (optimized.actors.find((actor) => actor.phase === 'pick') ??
                optimized.actors.find((actor) => actor.phase === 'hold') ??
                optimized.actors.find((actor) => actor.move))?.move;
            const label = operation
                ? translate('{id} · {metres} m al prelievo', {id: operation.id, metres: distance.format(operation.pickupDistance)})
                : optimized.finished ? translate('Tutti i pallet a bordo') : translate('Attesa del primo prelievo');
            text(choice, label);
            const mass = optimized.placed.reduce((sum, item) => sum + item.weight, 0);
            updateCenterOfMass(optimized.placed, mass);
            return {placed: optimized.placed, latest: optimized.latest, mass, operation, label, finished: optimized.finished};
        }

        return { show, draw, setFocus, get focused() { return focused; }, optimized: plans.optimized.jobs,
            completion, fifoResult: plans.fifo.jobs.filter((move) => move.item).length };
    };
})();

