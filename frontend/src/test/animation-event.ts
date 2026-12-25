// O jsdom não tem AnimationEvent. Sem ele, o React escuta o "webkitAnimationEnd" no lugar do "animationend", e o
// fireEvent.animationEnd dos testes não chega ao onAnimationEnd. O React decide isso quando o react-dom carrega, por
// isso o setup importa este arquivo antes do @testing-library/react. (Os testes do worker rodam sem window.)
if (typeof window !== 'undefined' && !('AnimationEvent' in window)) {
  Object.defineProperty(window, 'AnimationEvent', { configurable: true, writable: true, value: Event })
}
