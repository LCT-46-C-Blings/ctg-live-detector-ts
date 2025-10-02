import { FhrSegment, UterusSegment } from "../types";

/**
 * Returns a human-readable string for a given diagnosis segment.
 *
 * @param {FhrSegment|UterusSegment} seg - a diagnosis segment
 * @returns {string} - a human-readable string for the diagnosis segment
 */
export function formatDiagnosis(seg: FhrSegment | UterusSegment) {
    const { type } = seg;

    switch (type) {
        case "bradycardia": return "Брадикардия";
        case "tachycardia": return "Тахикардия";
        case "deceleration_early": return "Ранняя децелерация";
        case "deceleration_late": return "Поздняя децелерация";
        case "deceleration_variable": return "Переменная децелерация";
        case "prolonged_deceleration": return "Длительная децелерация";
        case "reduced_variability": return "Снижение вариабельности";
        case "sinusoidal_pattern": return "Синусоидальный ритм";
        case "signal_loss": return "Потеря сигнала";
        case "contraction": return "Схватка";
        case "long_contraction": return "Длительная схватка";
        case "tachysystole": return "Тахисистолия";
        case "hypertonus": return "Гипертонус";
    }
}