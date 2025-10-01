import { UterusSegment } from "../types";

export type UterusPoint = { time: number; uterus: number };

export interface UterusParams {
  contractionDetectThreshold: number; // над фоновым тонусом
  contractionHysteresis: number;
  minContractionDurSec: number;       // >=30
  longContractionDurSec: number;      // >=120
  hypertonusLevel: number;            // абсолютный уровень (после калибровки)
  hypertonusMinDurSec: number;        // >=120
  tachysystoleWindowSec: number;      // 600
  tachysystoleMinCount: number;       // >=5

  // Оценка тонуса (EMA)
  tonusSmoothSec?: number;            // по умолч. 60–120 c
}

const DEFAULT_TONUS_SMOOTH = 90;

export class UterusStreamingDetector {
  private p: UterusParams;
  private last: UterusPoint | null = null;

  // фоновый тонус (EMA)
  private tonus: number | null = null;

  // схватка
  private inContr = false;
  private contrStart: number = 0;
  private contrPeakTime: number = 0;
  private contrPeakValue: number = -Infinity;

  // массив завершённых схваток (по endTime) для тахисистолии
  private finishedContractions: { start: number; end: number; peakTime: number }[] = [];

  // гипертонус
  private hyperOn: number | null = null;

  constructor(p: UterusParams) {
    this.p = p;
  }

  push(u: UterusPoint): { uterusSegments: UterusSegment[]; contractionPeaks: number[] } {
    const out: UterusSegment[] = [];

    // EMA фона по Δt
    if (this.tonus == null) {
      this.tonus = u.uterus;
    } else if (this.last) {
      const dt = Math.max(1e-3, u.time - this.last.time);
      const tau = this.p.tonusSmoothSec ?? DEFAULT_TONUS_SMOOTH;
      const alpha = 1 - Math.exp(-dt / tau);
      this.tonus = this.tonus + alpha * (u.uterus - this.tonus);
    }

    const base = this.tonus ?? u.uterus;
    const aboveOn = u.uterus >= base + this.p.contractionDetectThreshold;
    const aboveHold = u.uterus >= base + Math.max(1, this.p.contractionDetectThreshold - this.p.contractionHysteresis);

    // вход/выход из схватки
    if (!this.inContr && aboveOn) {
      this.inContr = true;
      this.contrStart = u.time;
      this.contrPeakTime = u.time;
      this.contrPeakValue = u.uterus;
    }

    if (this.inContr) {
      if (u.uterus > this.contrPeakValue) {
        this.contrPeakValue = u.uterus;
        this.contrPeakTime = u.time;
      }
      if (!aboveHold) {
        // закрываем схватку
        const end = u.time;
        const dur = end - this.contrStart;
        if (dur >= this.p.minContractionDurSec) {
          out.push({
            type: dur >= this.p.longContractionDurSec ? "long_contraction" : "contraction",
            startTime: this.contrStart,
            endTime: end,
            durationSec: dur,
            peakTime: this.contrPeakTime,
            peakValue: this.contrPeakValue,
          });
          this.finishedContractions.push({ start: this.contrStart, end, peakTime: this.contrPeakTime });
          // чистим старые для тахисистолии
          const left = end - this.p.tachysystoleWindowSec;
          this.finishedContractions = this.finishedContractions.filter(c => c.end >= left);

          // тахисистолия
          if (this.finishedContractions.length >= this.p.tachysystoleMinCount) {
            const winStart = this.finishedContractions[0].end;
            const winEnd = end;
            out.push({
              type: "tachysystole",
              startTime: winStart,
              endTime: winEnd,
              durationSec: winEnd - winStart,
              details: { count: this.finishedContractions.length },
            });
            // после сообщения — не чистим массив: пусть накапливается, но окно всё равно движется
          }
        }
        this.inContr = false;
      }
    }

    // гипертонус (абсолютный уровень дольше порога)
    const highTonus = u.uterus >= this.p.hypertonusLevel;
    if (highTonus) {
      if (this.hyperOn == null) this.hyperOn = u.time;
    } else if (this.hyperOn != null) {
      const dur = u.time - this.hyperOn;
      if (dur >= this.p.hypertonusMinDurSec) {
        out.push({
          type: "hypertonus",
          startTime: this.hyperOn,
          endTime: u.time,
          durationSec: dur,
        });
      }
      this.hyperOn = null;
    }

    this.last = u;
    // вернём пики завершившихся схваток для синхронизации с FHR
    const peaks = out.filter(s => s.type === "contraction" || s.type === "long_contraction")
      .map(s => s.peakTime!)
      // плюс пики заранее накопленных завершённых
      .concat(this.finishedContractions.map(c => c.peakTime));

    return { uterusSegments: out, contractionPeaks: peaks };
  }
}
