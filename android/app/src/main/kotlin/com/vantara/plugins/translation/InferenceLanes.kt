package com.vantara.plugins.translation
/** Individual heavy calls share cores fairly; detector owns its separate small session. */
enum class InferenceWork { DETECT, CONFIRM, READ, HEAVY }
/**
 * One model call owns the CPU at a time (S23: RT-DETR beside CTD/BubbleSeg created
 * 8–30s oversubscription spikes). The owner is chosen by reader priority, not FIFO:
 * [PriorityGate.run] publishes the caller's live priority in [priority], so the visible
 * page's next model call waits for at most the one call already running — never for a
 * whole queued Analyze/Render of a page further away.
 *
 * READ (أسطر صفحة سريعة: أربعة نداءات خيطها واحد) تجاور DETECT وحده (خيطان)، فتُكشف صفحة بينما تُقرأ التي قبلها
 * ويصير زمن الصفحة أطول المرحلتين لا مجموعهما. لا تجاور HEAVY أبدًا.
 */
class InferenceLanes {
 companion object {
  /** Lower = sooner. Read at grant time so a focus change re-orders waiting calls. */
  val priority = ThreadLocal<(() -> Long)?>()
  private const val UNRANKED = Long.MAX_VALUE / 2
 }
 private class Waiter(val key:()->Long,val seq:Long,val work:InferenceWork) {var granted=false}
 private val monitor=Object()
 private val waiters=ArrayList<Waiter>()
 private var held:InferenceWork?=null
 private var reading=false
 private var seq=0L
 fun <T> run(work:InferenceWork,budget:InferenceBudget?=null,block:()->T):T {
  // OCR confirmation is tiny and may run while a model owns the CPU. RT-DETR is not.
  if(work==InferenceWork.CONFIRM) {budget?.check();return block()}
  return runCompute(work,budget,block)
 }
 fun <T> run(expensive:Boolean,budget:InferenceBudget?=null,block:()->T):T =
  if(expensive) run(InferenceWork.HEAVY,budget,block) else run(InferenceWork.DETECT,budget,block)
 private fun free(work:InferenceWork):Boolean = when(work) {
  InferenceWork.READ -> !reading && held!=InferenceWork.HEAVY
  InferenceWork.DETECT -> held==null
  else -> held==null && !reading
 }
 private fun takeLocked(work:InferenceWork) {if(work==InferenceWork.READ) reading=true else held=work}
 private fun freeLocked(work:InferenceWork) {if(work==InferenceWork.READ) reading=false else held=null; grantLocked()}
 /** الأعلى أولوية أولًا؛ ومن لا يستطيع البدء الآن لا يسدّ على من يستطيع إلا إن كان أسبق منه وثقيلًا ينتظر الفراغ. */
 private fun grantLocked() {
  var granted=false
  val order=waiters.map {it to runCatching {it.key()}.getOrDefault(UNRANKED)}.sortedWith(compareBy({it.second},{it.first.seq}))
  for((w,_) in order) {
   if(!free(w.work)) {if(w.work==InferenceWork.HEAVY) break else continue}
   takeLocked(w.work);waiters.remove(w);w.granted=true;granted=true
  }
  if(granted) monitor.notifyAll()
 }
 private fun <T> runCompute(work:InferenceWork,budget:InferenceBudget?,block:()->T):T {
  synchronized(monitor) {
   val me=Waiter(priority.get() ?: {UNRANKED},seq++,work)
   waiters.add(me);grantLocked()
   while(!me.granted) {
    try {
     budget?.check()
     monitor.wait(if(budget==null) 0L else minOf(25L,maxOf(1L,budget.remainingMs())))
    } catch(e:Throwable) {
     if(me.granted) freeLocked(work) else {waiters.remove(me);grantLocked()}
     throw e
    }
   }
  }
  try {budget?.check();return block()} finally {synchronized(monitor) {freeLocked(work)}}
 }
}
