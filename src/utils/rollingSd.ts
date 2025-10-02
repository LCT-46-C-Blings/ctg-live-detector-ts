export class RollingSD {
    private winSec: number;
    private buf: { time: number; value: number }[] = [];
    private _mean = 0;
    private _m2 = 0;

    /**
     * Creates a new RollingSD object.
     * @param winSec - window size in seconds
     */
    constructor(winSec: number) {
        this.winSec = Math.max(1, winSec);
    }

    /**
     * Recomputes mean and m2 using Welford's algorithm for incremental computation of variance.
     * Called when the buffer is modified.
     */
    private recompute() {
        // Пересчёт по Welford при усечении окна
        const n = this.buf.length;
        if (n === 0) { this._mean = 0; this._m2 = 0; return; }
        let mean = 0, m2 = 0, k = 0;
        for (const x of this.buf) {
            k++;
            const delta = x.value - mean;
            mean += delta / k;
            m2 += delta * (x.value - mean);
        }
        this._mean = mean;
        this._m2 = m2;
    }

    /**
     * Adds a new value to the buffer.
     * If the buffer size exceeds the window size, the oldest values are dropped.
     * @param time - timestamp of the value in seconds
     * @param value - value to add
     */
    push(time: number, value: number) {
        this.buf.push({ time, value });
        const left = time - this.winSec;
        let dropped = false;
        while (this.buf.length && this.buf[0].time < left) {
            this.buf.shift();
            dropped = true;
        }
        if (dropped) this.recompute();
        else {
            // инкрементально
            const n = this.buf.length;
            const delta = value - this._mean;
            this._mean += delta / n;
            this._m2 += delta * (value - this._mean);
        }
    }

    /**
     * Calculates the sample standard deviation of the values in the buffer.
     * If there are less than 2 values in the buffer, returns 0.
     * @returns the sample standard deviation
     */
    sd(): number {
        const n = this.buf.length;
        if (n < 2) return 0;
        return Math.sqrt(this._m2 / (n - 1));
    }

    /**
     * Calculates the sample mean of the values in the buffer.
     * If there are no values in the buffer, returns 0.
     * @returns the sample mean
     */
    mean(): number {
        return this._mean;
    }

    /**
     * Returns an array of the values in the buffer.
     * @returns an array of numbers
     */
    values(): number[] {
        return this.buf.map(b => b.value);
    }

    /**
     * Calculates the time span of the values in the buffer.
     * If there are less than 2 values in the buffer, returns 0.
     * @returns the time span of the values in the buffer
     */
    span(): number {
        if (this.buf.length < 2) return 0;
        return this.buf[this.buf.length - 1].time - this.buf[0].time;
    }
}
