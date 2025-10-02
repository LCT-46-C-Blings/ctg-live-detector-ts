export class RollingMedian {
    private winSec: number;
    private buf: { time: number; value: number }[] = [];
    /**
     * Constructor for RollingMedian.
     * @param winSec - window size in seconds
     * If winSec is less than 1, it is set to 1.
     */
    constructor(winSec: number) {
        this.winSec = Math.max(1, winSec);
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
        while (this.buf.length && this.buf[0].time < left) this.buf.shift();
    }
    /**
     * Calculates the median value of the buffer.
     * If the buffer is empty, returns NaN.
     * The median is calculated by sorting the values and taking the middle one.
     * If the buffer length is even, the median is the average of the two middle values.
     * @returns the median value of the buffer
     */
    median(): number {
        if (this.buf.length === 0) return NaN;
        const arr = this.buf.map(b => b.value).sort((a, b) => a - b);
        const m = Math.floor(arr.length / 2);
        return arr.length % 2 ? arr[m] : (arr[m - 1] + arr[m]) / 2;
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
