package dev.vantara.runtime.http;

import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.TimeUnit;

/**
 * Request slots shared by every source of the runtime, without letting slow sources hold all of them.
 *
 * With one plain counter, two sources whose sites do not answer held every slot for the length of their network
 * deadline, so a third source with a healthy site waited behind them and was refused. Here a source always gets
 * its first {@code floor} slots while any is free, and takes more only while {@code floor} others stay free.
 */
public final class FairSlots {
    private final int total,floor;
    private final Map<String,Integer> held=new HashMap<>();
    private int active;
    public FairSlots(int total,int floor) {
        if(floor<1||total<floor)throw new IllegalArgumentException("Invalid slots");
        this.total=total;this.floor=floor;
    }
    private boolean admits(String source) {
        int free=total-active;
        return free>0&&(held.getOrDefault(source,0)<floor||free>floor);
    }
    /** @return whether a slot was taken; the caller then owes one {@link #release} for the same source. */
    public synchronized boolean tryAcquire(String source,long timeout,TimeUnit unit) throws InterruptedException {
        long deadline=System.nanoTime()+unit.toNanos(timeout);
        while(!admits(source)) {
            long left=deadline-System.nanoTime();
            if(left<=0)return false;
            wait(Math.max(1,TimeUnit.NANOSECONDS.toMillis(left)));
        }
        active++;held.merge(source,1,Integer::sum);return true;
    }
    public synchronized void release(String source) {
        active--;held.computeIfPresent(source,(key,count)->count==1?null:count-1);
        notifyAll();
    }
}
