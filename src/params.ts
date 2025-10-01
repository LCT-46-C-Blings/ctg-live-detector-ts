export interface StreamingParams {
  // baseline
  baselineWinSec: number;     // окно медианы
  baselineSmoothSec: number;  // постоянная времени EMA (сек)

  // нормальный коридор baseline (для бради/тахи)
  normalBaselineMin: number;  // 110
  normalBaselineMax: number;  // 160
  sustainedAbnormalBaselineMinDurSec: number; // >= 10 мин

  // децелерации
  decelMinDepthBpm: number;   // >=15
  decelMinDurSec: number;     // >=15
  decelMaxDurSec: number;     // <=120
  prolongedDecelMinDurSec: number; // >=120
  prolongedDecelMaxDurSec: number; // <=600
  hysteresisBpm: number;      // 5
  earlyLateWindowSec: number; // окно синхронизации с пиком схватки

  // uterus
  contractionDetectThreshold: number; // над тонусом
  contractionHysteresis: number;
  minContractionDurSec: number;       // >=30
  longContractionDurSec: number;      // >=120
  hypertonusLevel: number;            // абсолютный уровень (после калибровки)
  hypertonusMinDurSec: number;        // >=120
  tachysystoleWindowSec: number;      // 600
  tachysystoleMinCount: number;       // >=5

  // вариабельность
  variabilityWinSec: number;          // окно SD по dev
  reducedVarSdThreshold: number;      // <5 уд/мин
  reducedVarMinDurSec: number;        // >=10 мин

  // синусоидальный паттерн
  sinusoidalMinDurSec: number;        // >=10 мин
  sinusoidalAmpRange: [number, number]; // 5..15 bpm
  sinusoidalFreqRangeHz: [number, number]; // 0.033..0.083 Гц (~12–30 c период)
  sinusoidalStability: number;        // ≤25% разброса

  // тех.параметры
  maxGapSec: number;                  // разрыв сигнала
  minMergeGapSec: number;             // объединение рядом стоящих
}

export const defaultParams: StreamingParams = {
  // Baseline
  baselineWinSec: 180,
  baselineSmoothSec: 25,

  // Нормальный коридор baseline
  normalBaselineMin: 110,
  normalBaselineMax: 160,
  sustainedAbnormalBaselineMinDurSec: 600, // 10 мин

  // Децелерации
  decelMinDepthBpm: 15,
  decelMinDurSec: 15,
  decelMaxDurSec: 120,
  prolongedDecelMinDurSec: 120,
  prolongedDecelMaxDurSec: 600,
  hysteresisBpm: 5,
  earlyLateWindowSec: 60,

  // Uterus
  contractionDetectThreshold: 20,
  contractionHysteresis: 10,
  minContractionDurSec: 30,
  longContractionDurSec: 120,
  hypertonusLevel: 15,
  hypertonusMinDurSec: 120,
  tachysystoleWindowSec: 600,
  tachysystoleMinCount: 5,

  // Variability
  variabilityWinSec: 60,
  reducedVarSdThreshold: 5,
  reducedVarMinDurSec: 600,

  // Синусоидальный паттерн
  sinusoidalMinDurSec: 600,
  sinusoidalAmpRange: [5, 15],
  sinusoidalFreqRangeHz: [0.033, 0.083], // 12–30 c период
  sinusoidalStability: 0.25,

  // Тех.
  maxGapSec: 10,
  minMergeGapSec: 10,
};
