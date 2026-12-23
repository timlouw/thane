/**
 * The events the DOM has a handler property for (`onclick`, `onerror`): an attribute named `on` and one of
 * them holds a script, which the browser runs when the event happens. The names are those TypeScript's DOM
 * library declares, and handler-attributes.test.ts holds the list to it.
 */
export const HANDLER_EVENTS: ReadonlySet<string> = new Set(
  (
    'abort addsourcebuffer addtrack afterprint animationcancel animationend animationiteration animationstart ' +
    'audioprocess auxclick beforeinput beforematch beforeprint beforetoggle beforeunload blocked blur boundary ' +
    'bufferedamountlow cancel canplay canplaythrough change click close closing command complete connect ' +
    'connecting connectionstatechange contextlost contextmenu contextrestored controllerchange copy cuechange ' +
    'currententrychange cut dataavailable datachannel dblclick dequeue devicechange devicemotion ' +
    'deviceorientation deviceorientationabsolute disconnect dispose drag dragend dragenter dragleave dragover ' +
    'dragstart drop durationchange emptied encrypted end ended enter enterpictureinpicture error exit finish ' +
    'focus formdata fullscreenchange fullscreenerror gamepadconnected gamepaddisconnected gatheringstatechange ' +
    'gotpointercapture hashchange icecandidate icecandidateerror iceconnectionstatechange icegatheringstatechange ' +
    'input invalid keydown keypress keystatuseschange keyup languagechange leavepictureinpicture load loadeddata ' +
    'loadedmetadata loadend loading loadingdone loadingerror loadstart lostpointercapture mark message ' +
    'messageerror midimessage mousedown mouseenter mouseleave mousemove mouseout mouseover mouseup mute navigate ' +
    'navigateerror navigatesuccess negotiationneeded offline online open orientationchange pagehide pagereveal ' +
    'pageshow pageswap paste pause payerdetailchange paymentmethodchange play playing pointercancel pointerdown ' +
    'pointerenter pointerleave pointerlockchange pointerlockerror pointermove pointerout pointerover ' +
    'pointerrawupdate pointerup popstate prioritychange processorerror progress ratechange readystatechange ' +
    'rejectionhandled release remove removesourcebuffer removetrack reset resize resourcetimingbufferfull resume ' +
    'scroll scrollend securitypolicyviolation seeked seeking select selectedcandidatepairchange selectionchange ' +
    'selectstart shippingaddresschange shippingoptionchange show signalingstatechange slotchange sourceclose ' +
    'sourceended sourceopen stalled start statechange stop storage submit success suspend timeout timeupdate ' +
    'toggle tonechange touchcancel touchend touchmove touchstart track transitioncancel transitionend ' +
    'transitionrun transitionstart uncapturederror unhandledrejection unload unmute update updateend updatefound ' +
    'updatestart upgradeneeded versionchange visibilitychange voiceschanged volumechange waiting waitingforkey ' +
    'webkitanimationend webkitanimationiteration webkitanimationstart webkittransitionend wheel'
  ).split(' '),
);

/**
 * The event of the DOM that `@name` was written for, when it is written another way: `keydown` for `@keyDown`, as
 * the DOM's events are in lower case, and `dblclick`. A listener under such a name is never called.
 */
export const domEventMeant = (name: string): string | undefined => {
  const event = name.toLowerCase();
  if (event === 'doubleclick') return 'dblclick';
  const known = HANDLER_EVENTS.has(event) || event === 'focusin' || event === 'focusout';
  return known && event !== name ? event : undefined;
};

/**
 * The event of an attribute that takes a `${…}` on `<tag>`, when a browser may run its text: every `on…` on an
 * element of HTML or SVG, as a browser can have an event that is not in the list, and the listed ones on a custom
 * element, which has attributes of its own.
 */
export const boundHandlerEvent = (attribute: string, tag: string): string | undefined =>
  handlerEvent(attribute) ?? (tag.includes('-') ? undefined : /^on([a-z]{3,})$/.exec(attribute.toLowerCase())?.[1]);

/** The event of a handler attribute (`onClick` → `click`: HTML reads an attribute's name in any case), or undefined */
export const handlerEvent = (attribute: string): string | undefined => {
  const name = attribute.toLowerCase();
  return name.startsWith('on') && HANDLER_EVENTS.has(name.slice(2)) ? name.slice(2) : undefined;
};
