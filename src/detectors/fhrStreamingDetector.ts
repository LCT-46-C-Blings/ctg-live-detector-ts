import { StreamingParams, defaultParams } from "../params";
import { FhrSegment, FhrSegType, Sample } from "../types";
import { RollingMedian } from "../utils/rollingMedian";
import { RollingSD } from "../utils/rollingSd";

/** Вспомогательное состояние для децелераций */
type DecelFSM = "idle" | "inDecel";
interface DecelState {
    state: DecelFSM;
    startTime: number;
    nadirTime: number;
    nadirDepth: number;
    baselineAtStart: number;
    minBpm: number;
    endTimeCandidate: number;
}

/** Поиск пиков/впадин для синусоидального паттерна */
interface Peak { t: number; v: number; kind: "max" | "min"; }

export class FhrStreamingDetector {
    private p: StreamingParams;
    private median: RollingMedian;
    private baselineEma: number | null = null;
    private varSD: RollingSD;
    private lastSample: Sample | null = null;
    private decel: DecelState | null = null;

    // бради/тахи (острые)
    private acuteBradyOn: number | null = null;
    private acuteBradyMinBpm = Infinity;
    private acuteTachyOn: number | null = null;
    private acuteTachyMaxBpm = -Infinity;

    // устойчивое отклонение baseline
    private lowBaselineOn: number | null = null;
    private highBaselineOn: number | null = null;

    // для классификации early/late
    private contractionPeaks: number[] = [];

    // для синусоидального паттерна
    private sinBuf: { t: number; dev: number }[] = [];
    private lastDerivSign: number | null = null; // знак производной dev
    private peaks: Peak[] = [];

    constructor(p: Partial<StreamingParams> = {}) {
        this.p = { ...defaultParams, ...p };
        this.median = new RollingMedian(this.p.baselineWinSec);
        this.varSD = new RollingSD(this.p.variabilityWinSec);
    }

    /** Передайте сюда времена пиков схваток для классификации децелераций. */
    syncContractions(peaks: number[]) {
        this.contractionPeaks = peaks.slice(); // предполагаем отсортированные
    }

    private nearestPeak(t: number): number | null {
        const arr = this.contractionPeaks;
        if (!arr.length) return null;
        // бинпоиск ближайшего справа
        let lo = 0, hi = arr.length - 1;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (arr[mid] < t) lo = mid + 1; else hi = mid;
        }
        const i = lo;
        const cand = [arr[i], arr[i - 1], arr[i + 1]].filter(
            (x): x is number => x != null
        );
        let best = cand[0];
        for (const x of cand) if (Math.abs(x - t) < Math.abs(best - t)) best = x;
        return best;
    }

    push(s: Sample): { fhrSegments: FhrSegment[] } {
        const out: FhrSegment[] = [];

        // Потеря сигнала
        if (this.lastSample && s.time - this.lastSample.time > this.p.maxGapSec) {
            out.push({
                type: "signal_loss",
                startTime: this.lastSample.time,
                endTime: s.time,
                durationSec: s.time - this.lastSample.time,
            });
        }

        // Baseline: медиана окна + EMA с постоянной времени baselineSmoothSec (по Δt)
        this.median.push(s.time, s.bpm);
        let baseMed = this.median.median();
        if (this.baselineEma == null || Number.isNaN(this.baselineEma)) {
            this.baselineEma = baseMed;
        } else if (this.lastSample) {
            const dt = Math.max(1e-3, s.time - this.lastSample.time); // сек
            const tau = Math.max(1, this.p.baselineSmoothSec);
            const alpha = 1 - Math.exp(-dt / tau);
            this.baselineEma = this.baselineEma + alpha * (baseMed - this.baselineEma);
        }
        const baseline = this.baselineEma ?? baseMed;

        // Variability
        const dev = s.bpm - baseline;
        this.varSD.push(s.time, dev);

        // Острые бради/тахикардии (по raw bpm)
        this.handleAcuteBradyTachy(s, baseline, out);

        // Устойчивый сдвиг baseline за пределы нормы
        this.handleSustainedBaseline(s.time, baseline, out);

        // Децелерации
        this.handleDeceleration(s, baseline, out);

        // Сниженная вариабельность
        this.handleReducedVariability(s, out);

        // Синусоидальный паттерн
        this.handleSinusoidalPattern(s.time, dev, out);

        this.lastSample = s;
        return { fhrSegments: out };
    }

    // ---------- Бради/Тахи (острые эпизоды по фактическому FHR) ----------
    private handleAcuteBradyTachy(s: Sample, baseline: number, out: FhrSegment[]) {
        const p = this.p;
        const bradyOn = s.bpm < p.normalBaselineMin - p.hysteresisBpm;
        const tachyOn = s.bpm > p.normalBaselineMax + p.hysteresisBpm;

        // бради
        if (bradyOn) {
            if (this.acuteBradyOn == null) {
                this.acuteBradyOn = s.time;
                this.acuteBradyMinBpm = s.bpm;
            } else {
                if (s.bpm < this.acuteBradyMinBpm) this.acuteBradyMinBpm = s.bpm;
            }
        } else if (this.acuteBradyOn != null) {
            // выключение: проверяем длительность >= decelMinDurSec (клинический порог "выраженная" ≥ 30 с)
            const dur = s.time - this.acuteBradyOn;
            if (dur >= this.p.decelMinDurSec) {
                out.push({
                    type: "bradycardia",
                    startTime: this.acuteBradyOn,
                    endTime: s.time,
                    durationSec: dur,
                    minBpm: Math.round(this.acuteBradyMinBpm),
                    baselineAtStart: baseline,
                    score: Math.min(1, (p.normalBaselineMin - (this.acuteBradyMinBpm || p.normalBaselineMin)) / 40),
                });
            }
            this.acuteBradyOn = null;
            this.acuteBradyMinBpm = Infinity;
        }

        // тахи
        if (tachyOn) {
            if (this.acuteTachyOn == null) {
                this.acuteTachyOn = s.time;
                this.acuteTachyMaxBpm = s.bpm;
            } else {
                if (s.bpm > this.acuteTachyMaxBpm) this.acuteTachyMaxBpm = s.bpm;
            }
        } else if (this.acuteTachyOn != null) {
            const dur = s.time - this.acuteTachyOn;
            if (dur >= this.p.decelMinDurSec) {
                out.push({
                    type: "tachycardia",
                    startTime: this.acuteTachyOn,
                    endTime: s.time,
                    durationSec: dur,
                    maxBpm: Math.round(this.acuteTachyMaxBpm),
                    baselineAtStart: baseline,
                    score: Math.min(1, ((this.acuteTachyMaxBpm || p.normalBaselineMax) - p.normalBaselineMax) / 40),
                });
            }
            this.acuteTachyOn = null;
            this.acuteTachyMaxBpm = -Infinity;
        }
    }

    // ---------- Устойчивое отклонение baseline ----------
    private handleSustainedBaseline(now: number, baseline: number, out: FhrSegment[]) {
        const p = this.p;
        const low = baseline < p.normalBaselineMin;
        const high = baseline > p.normalBaselineMax;

        if (low) {
            if (this.lowBaselineOn == null) this.lowBaselineOn = now;
        } else if (this.lowBaselineOn != null) {
            const dur = now - this.lowBaselineOn;
            if (dur >= p.sustainedAbnormalBaselineMinDurSec) {
                out.push({
                    type: "bradycardia",
                    startTime: this.lowBaselineOn,
                    endTime: now,
                    durationSec: dur,
                    details: { sustainedBaseline: true, baselineMean: baseline },
                    score: 1,
                });
            }
            this.lowBaselineOn = null;
        }

        if (high) {
            if (this.highBaselineOn == null) this.highBaselineOn = now;
        } else if (this.highBaselineOn != null) {
            const dur = now - this.highBaselineOn;
            if (dur >= p.sustainedAbnormalBaselineMinDurSec) {
                out.push({
                    type: "tachycardia",
                    startTime: this.highBaselineOn,
                    endTime: now,
                    durationSec: dur,
                    details: { sustainedBaseline: true, baselineMean: baseline },
                    score: 1,
                });
            }
            this.highBaselineOn = null;
        }
    }

    // ---------- Децелерации ----------
    private handleDeceleration(s: Sample, baseline: number, out: FhrSegment[]) {
        const p = this.p;
        const depth = baseline - s.bpm;
        const enter = depth >= p.decelMinDepthBpm;
        const hold = depth >= Math.max(p.hysteresisBpm, p.decelMinDepthBpm / 2);

        if (!this.decel) {
            if (enter) {
                this.decel = {
                    state: "inDecel",
                    startTime: s.time,
                    nadirTime: s.time,
                    nadirDepth: depth,
                    baselineAtStart: baseline,
                    minBpm: s.bpm,
                    endTimeCandidate: s.time,
                };
            }
            return;
        }

        // state = inDecel
        if (depth > this.decel.nadirDepth) {
            this.decel.nadirDepth = depth;
            this.decel.nadirTime = s.time;
        }
        if (s.bpm < this.decel.minBpm) this.decel.minBpm = s.bpm;

        if (hold) {
            this.decel.endTimeCandidate = s.time;
        } else {
            // закрываем
            const dur = this.decel.endTimeCandidate - this.decel.startTime;
            if (dur >= p.decelMinDurSec && dur <= p.decelMaxDurSec) {
                const type = this.classifyDeceleration(this.decel);
                out.push({
                    type,
                    startTime: this.decel.startTime,
                    endTime: this.decel.endTimeCandidate,
                    durationSec: dur,
                    minBpm: this.decel.minBpm,
                    baselineAtStart: this.decel.baselineAtStart,
                    nadirTime: this.decel.nadirTime,
                    depthBpm: this.decel.nadirDepth,
                    score: Math.min(1, (this.decel.nadirDepth - p.decelMinDepthBpm) / 30),
                });
            } else if (dur >= p.prolongedDecelMinDurSec && dur <= p.prolongedDecelMaxDurSec) {
                out.push({
                    type: "prolonged_deceleration",
                    startTime: this.decel.startTime,
                    endTime: this.decel.endTimeCandidate,
                    durationSec: dur,
                    minBpm: this.decel.minBpm,
                    baselineAtStart: this.decel.baselineAtStart,
                    nadirTime: this.decel.nadirTime,
                    depthBpm: this.decel.nadirDepth,
                    score: Math.min(1, 0.5 + (this.decel.nadirDepth - p.decelMinDepthBpm) / 30),
                });
            }
            this.decel = null;
        }
    }

    private classifyDeceleration(d: DecelState): FhrSegType {
        const peak = this.nearestPeak(d.nadirTime);
        if (peak == null) return "deceleration_variable";
        const dt = d.nadirTime - peak; // <0 — раньше пика
        const W = this.p.earlyLateWindowSec;
        if (dt <= 0 && Math.abs(dt) <= W) return "deceleration_early";
        if (dt > 0 && dt <= W) return "deceleration_late";
        return "deceleration_variable";
    }

    // ---------- Сниженная вариабельность ----------
    private reducedVarOn: number | null = null;
    private handleReducedVariability(s: Sample, out: FhrSegment[]) {
        const sd = this.varSD.sd();
        const thr = this.p.reducedVarSdThreshold;
        const minDur = this.p.reducedVarMinDurSec;

        if (sd < thr) {
            if (this.reducedVarOn == null) this.reducedVarOn = s.time;
        } else if (this.reducedVarOn != null) {
            const dur = s.time - this.reducedVarOn;
            if (dur >= minDur) {
                out.push({
                    type: "reduced_variability",
                    startTime: this.reducedVarOn,
                    endTime: s.time,
                    durationSec: dur,
                    score: Math.min(1, (thr - sd) / Math.max(1, thr)),
                    details: { sdAtEnd: sd },
                });
            }
            this.reducedVarOn = null;
        }
    }

    // ---------- Синусоидальный паттерн ----------
    private handleSinusoidalPattern(t: number, dev: number, out: FhrSegment[]) {
        const p = this.p;
        // накапливаем dev в буфере как есть, окно скользящее = sinusoidalMinDurSec
        this.sinBuf.push({ t, dev });
        const left = t - p.sinusoidalMinDurSec;
        while (this.sinBuf.length && this.sinBuf[0].t < left) this.sinBuf.shift();

        // детекция экстремумов по смене знака производной
        const n = this.sinBuf.length;
        if (n < 3) return;
        const vPrev = this.sinBuf[n - 2].dev;
        const vNow = this.sinBuf[n - 1].dev;
        const dv = vNow - vPrev;
        const sign = dv === 0 ? (this.lastDerivSign ?? 0) : (dv > 0 ? 1 : -1);

        if (this.lastDerivSign != null && sign !== this.lastDerivSign) {
            // Экстремум в точке n-2
            const peakIdx = n - 2;
            const kind: Peak["kind"] = this.lastDerivSign > 0 ? "max" : "min";
            this.peaks.push({ t: this.sinBuf[peakIdx].t, v: this.sinBuf[peakIdx].dev, kind });
            // чистим пики старше окна
            while (this.peaks.length && this.peaks[0].t < left) this.peaks.shift();
            this.tryEmitSinusoidal(out);
        }
        this.lastDerivSign = sign;
    }

    private tryEmitSinusoidal(out: FhrSegment[]) {
        const p = this.p;
        // нужны как минимум несколько циклов (>=5 экстремумов)
        if (this.peaks.length < 6) return;

        // берём только пики за окно
        const peaks = this.peaks;
        // последовательности min-max даёт полуамплитуды
        const amps: number[] = [];
        const periods: number[] = [];

        for (let i = 1; i < peaks.length; i++) {
            const a = peaks[i - 1], b = peaks[i];
            const dt = b.t - a.t;
            if (dt <= 0) continue;
            // период по макс→макс или мин→мин
            if (a.kind === b.kind) periods.push(dt);
            // амплитуда по попарным min/max
            if (a.kind !== b.kind) amps.push(Math.abs(b.v - a.v) / 2);
        }

        if (periods.length < 2 || amps.length < 2) return;

        const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
        const mAmp = mean(amps);
        const mPer = mean(periods);
        const f = 1 / mPer; // Гц
        const ampOk = mAmp >= p.sinusoidalAmpRange[0] && mAmp <= p.sinusoidalAmpRange[1];
        const fOk = f >= p.sinusoidalFreqRangeHz[0] && f <= p.sinusoidalFreqRangeHz[1];

        const std = (xs: number[]) => {
            const m = mean(xs);
            const v = xs.reduce((acc, x) => acc + (x - m) ** 2, 0) / Math.max(1, xs.length - 1);
            return Math.sqrt(v);
        };
        const stabAmp = std(amps) / Math.max(1e-6, mAmp); // относит. нестабильность
        const stabPer = std(periods) / Math.max(1e-6, mPer);

        const stable = stabAmp <= p.sinusoidalStability && stabPer <= p.sinusoidalStability;

        const windowStart = peaks[0].t;
        const windowEnd = peaks[peaks.length - 1].t;
        const dur = windowEnd - windowStart;

        if (dur >= p.sinusoidalMinDurSec && ampOk && fOk && stable) {
            out.push({
                type: "sinusoidal_pattern",
                startTime: windowStart,
                endTime: windowEnd,
                durationSec: dur,
                score: 1,
                details: { meanAmp: mAmp, meanPeriod: mPer, freqHz: f, stabAmp, stabPer },
            });
            // чтобы не спамить: сбросить пики и начать заново
            this.peaks = [];
            this.sinBuf = [];
            this.lastDerivSign = null;
        }
    }

    // Метрики для UI/диагностики
    getBaseline(): number { return this.baselineEma ?? this.median.median(); }
    getSD(): number { return this.varSD.sd(); }
}
