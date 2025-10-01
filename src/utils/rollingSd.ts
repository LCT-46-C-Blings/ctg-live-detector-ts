export class RollingSD {
    private winSec: number;
    private buf: { time: number; value: number }[] = [];
    private _mean = 0;
    private _m2 = 0;

    constructor(winSec: number) {
        this.winSec = Math.max(1, winSec);
    }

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

    sd(): number {
        const n = this.buf.length;
        if (n < 2) return 0;
        return Math.sqrt(this._m2 / (n - 1));
    }

    mean(): number {
        return this._mean;
    }

    values(): number[] {
        return this.buf.map(b => b.value);
    }

    span(): number {
        if (this.buf.length < 2) return 0;
        return this.buf[this.buf.length - 1].time - this.buf[0].time;
    }
}
