/** What the camera does when the user locks the screen (electron/senses/locked-screen.ts), said wherever the camera is turned on: its panel, the privacy page, the chat's card, the dialog. */
export const CAMERA_LOCK_TEXT = '你自己锁屏时，摄像头先停，解锁再接着看；电脑没人动自己锁的，照旧看；分不清时，当成你自己锁的。怎么分清：锁屏那一刻读一次你多久没动键盘鼠标，不保存、不发出去、也不告诉她。';
export const CAMERA_LOCK_ENGLISH = 'When you lock the screen yourself, the camera stops until you unlock it; when the computer locks itself because nobody touched it, it goes on. When it cannot tell, it counts as you. To tell the two apart, how long ago you last touched the keyboard or mouse is read once at that moment; it is not saved, sent or told to her.';
/** The same for the chat's card, which has room for a sentence. */
export const CAMERA_LOCK_SHORT = '你自己锁屏时先停，电脑自己锁的照旧看（锁屏那刻读一次多久没动键鼠，不存不发）。';
export const CAMERA_LOCK_SHORT_ENGLISH = 'Your own screen lock stops it, the computer\'s own does not (your last key or mouse touch is read once then, not saved or sent).';
