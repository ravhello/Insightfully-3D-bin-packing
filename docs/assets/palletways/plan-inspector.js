(() => {
  "use strict";

  const root = document.querySelector("[data-plan-inspector]");
  const replay = document.querySelector("[data-packing-demo]");
  if (!root || !replay?.dataset.packingSrc) return;

  const select = root.querySelector("select");
  const detail = root.querySelector("[data-plan-detail]");
  const follow = root.querySelector("[data-plan-follow]");
  let latest;
  let followSelection;
  replay.addEventListener("packing:placement", (event) => {
    if (event.detail.scenario !== "truck") return;
    latest = event.detail.itemId;
    followSelection?.();
  });
  const fields = Object.fromEntries(
    ["position", "size", "orientation", "weight", "support", "bearing", "balance"]
      .map(key => [key, root.querySelector("[data-plan-" + key + "]")])
  );
  const format = new Intl.NumberFormat("en-GB", {maximumFractionDigits: 2});
  const signed = new Intl.NumberFormat("en-GB", {
    maximumFractionDigits: 2,
    signDisplay: "exceptZero",
  });

  async function mount() {
    try {
      const response = await fetch(replay.dataset.packingSrc);
      if (!response.ok) return;
      const {truck} = await response.json();
      const items = [...truck.items].sort((a, b) => a.order - b.order);
      const byId = new Map(items.map(item => [item.id, item]));
      const supportedWeight = new Map();
      for (const item of items) {
        if (item.support) {
          supportedWeight.set(item.support, (supportedWeight.get(item.support) ?? 0) + item.weight);
        }
        select.add(new Option(item.order + " · " + item.id, item.id));
      }

      function show() {
        const item = byId.get(select.value);
        if (!item) return;
        const support = item.support ? byId.get(item.support) : null;
        const loadAbove = supportedWeight.get(item.id) ?? 0;
        const offset = item.centerOfMass[0] - truck.bin.size[0] / 2;
        detail.textContent = item.level === 1
          ? "Floor placement · Row " + item.row
          : "Upper placement · Row " + item.row + " · support loaded at step " + support.order;
        fields.position.textContent = item.position.map(value => format.format(value)).join(", ") + " cm";
        fields.size.textContent = item.size.map(value => format.format(value)).join(" × ") + " cm";
        fields.orientation.textContent = item.rotation === 0
          ? "Original orientation"
          : "Quarter turn on the floor";
        fields.weight.textContent = format.format(item.weight) + " / " + format.format(item.totalWeight) + " kg";
        fields.support.textContent = support ? support.id + " / " + item.supportSurfacePercent + "%" : "Trailer floor";
        fields.bearing.textContent = format.format(loadAbove) + " / " + format.format(item.capacity) + " kg";
        fields.balance.textContent = signed.format(offset) + " cm";
      }

      followSelection = () => {
        if (follow.getAttribute("aria-pressed") !== "true") return;
        const id = latest ?? items[0].id;
        if (select.value === id) return;
        select.value = id;
        show();
      };
      select.addEventListener("change", () => {
        follow.setAttribute("aria-pressed", "false");
        show();
      });
      follow.addEventListener("click", () => {
        const enable = follow.getAttribute("aria-pressed") !== "true";
        follow.setAttribute("aria-pressed", String(enable));
        if (enable) followSelection();
      });
      followSelection();
      show();
      root.hidden = false;
    } catch (error) {
      // The replay, fixture link and static technical notes are still available.
      console.warn("Could not load the Palletways placement inspector.", error);
    }
  }

  mount();
})();
