export class RollingMedian {
    private winSec: number;
    private buf: { time: number; value: number }[] = [];
    constructor(winSec: number) {
        this.winSec = Math.max(1, winSec);
    }
    push(time: number, value: number) {
        this.buf.push({ time, value });
        const left = time - this.winSec;
        while (this.buf.length && this.buf[0].time < left) this.buf.shift();
    }
    median(): number {
        if (this.buf.length === 0) return NaN;
        const arr = this.buf.map(b => b.value).sort((a, b) => a - b);
        const m = Math.floor(arr.length / 2);
        return arr.length % 2 ? arr[m] : (arr[m - 1] + arr[m]) / 2;
    }
    values(): number[] {
        return this.buf.map(b => b.value);
    }
    span(): number {
        if (this.buf.length < 2) return 0;
        return this.buf[this.buf.length - 1].time - this.buf[0].time;
    }
}
