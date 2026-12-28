declare const ol: any;

/** The calculator's aerial photo background (PDOK) and its nature areas layer, as they are configured there. */
const AERIAL = "Actueel_orthoHR";
const NATURE = "wms_nature_areas_view";

/** Image resolutions for the nature areas, a factor √2 apart: the camera zooms all the time, and a single-image WMS
 * otherwise asks the server for a new picture on every frame. In between, OpenLayers scales the last picture. */
const NATURE_RESOLUTIONS = Array.from({ length: 28 }, (_, i) => 4096 / Math.SQRT2 ** i);

/** Km of ground in view: the nature areas show in full up to the first and are gone from the second. In the wide
 * views their polygons and names cover the ice (the Waddenzee and the IJsselmeer above all). */
const NATURE_FULL_KM = 40;
/** Share of the calculator's own opacity the nature areas get at most, so they stay behind the ice in the close views. */
const NATURE_SHARE = 0.55;
const NATURE_GONE_KM = 100;

interface Saved {
  layer: any;
  visible: boolean;
  zIndex: number | undefined;
}

function flatten(layers: any[]): any[] {
  return layers.flatMap((l) => (l instanceof ol.layer.Group ? flatten(l.getLayers().getArray()) : [l]));
}

const isBackground = (l: any) => l.getSource?.() instanceof ol.source.WMTS;
const isAerial = (l: any) => isBackground(l) && l.getSource().getLayer() === AERIAL;
const isNature = (l: any) => String(l.getSource?.()?.getParams?.()?.LAYERS ?? "").includes(NATURE);

/** While the ice age runs: the aerial photo as background, and the nature areas on top of the ice in the close views,
 * from a copy of the calculator's layer that keeps its filter and opacity. */
export class MapLayers {
  private readonly map: any;
  private saved: Saved[] = [];
  private added: any[] = [];
  private nature: any = null;
  private natureOpacity = 1;

  constructor(map: any, iceZIndex: number) {
    this.map = map;
    const all = flatten(map.getLayers().getArray());
    const aerial = all.find(isAerial);
    if (aerial) for (const l of all.filter(isBackground)) this.set(l, l === aerial, l.getZIndex());
    const nature = all.find(isNature);
    if (nature) {
      const source = nature.getSource();
      const copy = new ol.layer.Image({
        source: new ol.source.ImageWMS({
          url: source.getUrl(),
          params: { ...source.getParams() },
          resolutions: NATURE_RESOLUTIONS,
        }),
        opacity: nature.getOpacity(),
        minResolution: nature.getMinResolution(),
        maxResolution: nature.getMaxResolution(),
        zIndex: iceZIndex + 1,
      });
      this.set(nature, false, nature.getZIndex());
      map.addLayer(copy);
      this.added.push(copy);
      this.nature = copy;
      this.natureOpacity = nature.getOpacity();
    }
  }

  /** Fades the nature areas out as the view widens; km is the height of ground in view. */
  fade(km: number) {
    if (!this.nature) return;
    const u = Math.min(Math.max(Math.log(km / NATURE_FULL_KM) / Math.log(NATURE_GONE_KM / NATURE_FULL_KM), 0), 1);
    const o = NATURE_SHARE * this.natureOpacity * (1 - u * u * (3 - 2 * u));
    this.nature.setOpacity(o);
    this.nature.setVisible(o > 0.005);
  }

  private set(layer: any, visible: boolean, zIndex: number | undefined) {
    this.saved.push({ layer, visible: layer.getVisible(), zIndex: layer.getZIndex() });
    layer.setVisible(visible);
    layer.setZIndex(zIndex);
  }

  restore() {
    this.added.forEach((l) => this.map.removeLayer(l));
    this.added = [];
    for (const s of this.saved.reverse()) {
      s.layer.setVisible(s.visible);
      s.layer.setZIndex(s.zIndex);
    }
    this.saved = [];
  }
}
