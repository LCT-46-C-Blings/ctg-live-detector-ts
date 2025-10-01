import { defaultParams, StreamingParams } from "./params";
import { UterusStreamingDetector, UterusParams, UterusPoint } from "./detectors/uterusStreamingDetector";
import { FhrSegment, UterusSegment, Sample } from "./types";
import { FhrStreamingDetector } from "./detectors/fhrStreamingDetector";

export type CtgParams = StreamingParams & UterusParams;

export class CtgLiveDetector {
  private fhr: FhrStreamingDetector;
  private uterus: UterusStreamingDetector;
  private params: CtgParams;

  // буфер последних пиков схваток (если нужно подтянуть перед первым FHR)
  private contractionPeaks: number[] = [];

  constructor(p: Partial<CtgParams> = {}) {
    // соберём общие параметры из наших дефолтов + частично от Uterus
    const uterusDefaults: UterusParams = {
      contractionDetectThreshold: defaultParams.contractionDetectThreshold,
      contractionHysteresis: defaultParams.contractionHysteresis,
      minContractionDurSec: defaultParams.minContractionDurSec,
      longContractionDurSec: defaultParams.longContractionDurSec,
      hypertonusLevel: defaultParams.hypertonusLevel,
      hypertonusMinDurSec: defaultParams.hypertonusMinDurSec,
      tachysystoleWindowSec: defaultParams.tachysystoleWindowSec,
      tachysystoleMinCount: defaultParams.tachysystoleMinCount,
      tonusSmoothSec: 90,
    };

    this.params = {
      ...(defaultParams as CtgParams),
      ...uterusDefaults,
      ...p,
    };

    this.fhr = new FhrStreamingDetector(this.params);
    this.uterus = new UterusStreamingDetector(this.params);
  }

  /** Сброс состояния обоих детекторов */
  reset() {
    this.fhr = new FhrStreamingDetector(this.params);
    this.uterus = new UterusStreamingDetector(this.params);
    this.contractionPeaks = [];
  }

  /** Обновление параметров на лету (мягкий перезапуск) */
  updateParams(patch: Partial<CtgParams>) {
    this.params = { ...this.params, ...patch };
    // Пересоздадим детекторы, чтобы точно применить окна и константы
    const savedPeaks = this.contractionPeaks.slice();
    this.reset();
    this.contractionPeaks = savedPeaks;
    this.fhr.syncContractions(this.contractionPeaks);
  }

  getParams(): CtgParams {
    return this.params;
  }

  /** Подаём точку FHR (time — в секундах, можно дробные; bpm — уд/мин) */
  pushFhr(s: Sample): { fhrSegments: FhrSegment[] } {
    // гарантируем, что FHR знает последние пики схваток
    if (this.contractionPeaks.length) {
      this.fhr.syncContractions(this.contractionPeaks);
    }
    return this.fhr.push(s);
  }

  /** Подаём точку матки (uterus — уже откалиброванная величина) */
  pushUterus(u: UterusPoint): { uterusSegments: UterusSegment[] } {
    const { uterusSegments, contractionPeaks } = this.uterus.push(u);
    // накапливаем и чистим пики по движущемуся окну — пусть FHR всегда видит актуальное
    if (contractionPeaks.length) {
      this.contractionPeaks = contractionPeaks;
      this.fhr.syncContractions(this.contractionPeaks);
    }
    return { uterusSegments };
  }

  /** Служебные метрики — удобно показывать в UI */
  getBaseline(): number { return this.fhr.getBaseline(); }
  getFhrSd(): number { return this.fhr.getSD(); }
}
