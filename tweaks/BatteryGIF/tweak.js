// SPDX-License-Identifier: AGPL-3.0-only
// Adapted for iPhone Duo fallback anchoring from SimplyRin/BatteryGIF (AGPL-3.0-only).
const LIST = {
  "Squircle 1": { url: "https://repo.rin.pink/jinsb/gifs/revealer_squircle.gif", margin: 4 / 498 },
};
const TAG = 0x52434F56;
const SIDE = 23;
const MAX_BYTES = 30 * 1024 * 1024;

let win, wrapper, bar, battery, anchor, hold = [];
let image, size = [1, 1], margin = 0;
let wanted = "", loading = 0, failures = 0;
let usingFallback = false;

function app() { return cls("UIApplication").sharedApplication(); }

function poolScene() {
  let any = null;
  for (const s of app().connectedScenes().allObjects()) {
    if (!s.respondsToSelector_("statusBarManager") || !s.statusBarManager().respondsToSelector_("reusePool")) continue;
    if (s.respondsToSelector_("isMainDisplayWindowScene") && s.isMainDisplayWindowScene()) return s;
    any = s;
  }
  return any;
}

function hideIcons() {
  if (!bar || !bar.respondsToSelector_("setAlpha:forPartWithIdentifier:")) return;
  for (const part of ["leading", "center", "trailing"]) {
    bar.call("setAlpha:forPartWithIdentifier:", 0, part + "PartIdentifier");
  }
}

function removeOld() {
  for (const w of app().windows()) {
    if (w.tag() !== TAG) continue;
    w.setHidden_(true);
    for (const v of w.subviews()) v.removeFromSuperview();
    w.setTag_(0);
  }
}

function makeBar() {
  const scene = poolScene();
  if (!scene) { log("no scene has a pool of status bars"); return false; }
  wrapper = scene.statusBarManager().reusePool().call("getReusableStatusBarWithReason:", "BatteryGIF");
  bar = wrapper && wrapper.statusBar();
  if (!bar) { log("the status bar is not as expected"); return false; }
  hideIcons();
  win = cls("UIWindow").alloc().initWithWindowScene_(scene);
  win.setTag_(TAG);
  win.setWindowLevel_(1000000);
  win.setUserInteractionEnabled_(false);
  win.setOpaque_(false);
  win.setBackgroundColor_(null);
  whenGone(win, "setHidden:", 1);
  whenGone(wrapper, "removeFromSuperview", 0);
  win.addSubview_(wrapper);
  win.setHidden_(false);
  return true;
}

function findBattery() {
  if (!bar || !bar.respondsToSelector_("foregroundView")) return null;
  const fg = bar.foregroundView();
  if (!fg || !fg.respondsToSelector_("subviews")) return null;
  const kinds = ["STUIStatusBarStaticBatteryView", "STUIStatusBarBatteryView"].map(cls).filter(k => k);
  return fg.subviews().reverse().find(v => kinds.some(k => v.isKindOfClass_(k))) || null;
}

function constrain(a, b, c, d, priority) {
  const both = [a, c].map((from, i) => from.call("constraintEqualToAnchor:constant:", [b, d][i][0], [b, d][i][1]));
  for (const x of both) { if (priority) x.setPriority_(priority); x.setActive_(true); }
  return both;
}

function holdOnBattery() {
  hold = constrain(anchor.centerXAnchor(), [battery.centerXAnchor(), 0], anchor.bottomAnchor(), [battery.topAnchor(), 0]);
}

function makeAnchor() {
  usingFallback = false;
  anchor = cls("UIView").alloc().init();
  anchor.setTranslatesAutoresizingMaskIntoConstraints_(false);

  battery = findBattery();
  const fg = bar && bar.respondsToSelector_("foregroundView") ? bar.foregroundView() : null;

  if (battery && fg) {
    hideIcons();
    fg.addSubview_(anchor);
    const region = bar.respondsToSelector_("regions") ? bar.regions().trailing : null;
    const guide = region && region.respondsToSelector_("layoutItem") ? region.layoutItem() : null;
    if (guide) constrain(anchor.centerXAnchor(), [guide.trailingAnchor(), -24], anchor.bottomAnchor(), [guide.topAnchor(), -1], 100);
    holdOnBattery();
    return true;
  }

  // iPhone Duo fallback: anchor to trailing region if present, otherwise to the overlay window.
  usingFallback = true;
  const region = bar && bar.respondsToSelector_("regions") ? bar.regions().trailing : null;
  const guide = region && region.respondsToSelector_("layoutItem") ? region.layoutItem() : null;

  if (fg && guide) {
    fg.addSubview_(anchor);
    constrain(anchor.centerXAnchor(), [guide.trailingAnchor(), -24], anchor.centerYAnchor(), [guide.centerYAnchor(), 0]);
    log("Duo fallback: anchored to trailing region");
    return true;
  }

  win.addSubview_(anchor);
  constrain(anchor.trailingAnchor(), [win.trailingAnchor(), -24], anchor.topAnchor(), [win.topAnchor(), 60]);
  log("Duo fallback: anchored to overlay window");
  return true;
}

function check() {
  if (usingFallback || !hold.length || hold[1].isActive()) return;
  const found = findBattery();
  if (found) { battery = found; holdOnBattery(); log("on the battery again"); }
}

function place() {
  if (!image) return;
  const scale = SIDE / Math.max(size[0], size[1]), w = size[0] * scale, h = size[1] * scale;
  const ox = Number(pref("offsetX") || 0);
  const oy = Number(pref("offsetY") || 0);
  image.setFrame_([-w / 2 + ox, h * (margin - 1) + oy, w, h]);
}

let queue;
function read(url, done) {
  if (!queue) queue = cls("NSOperationQueue").alloc().init();
  const op = cls("NSInvocationOperation").alloc().call("initWithTarget:selector:object:", cls("_NSInlineData").superclass(), "dataWithContentsOfURL:", url);
  queue.addOperation_(op);
  let left = 240;
  const wait = () => {
    if (op.isFinished()) done(op.result());
    else if (--left > 0) after(0.5, wait);
    else { op.cancel(); done(null); }
  };
  after(0.2, wait);
}

function documents() {
  return __send("~/Documents", "stringByExpandingTildeInPath", []);
}

function fileURL(name) {
  const folder = documents();
  if (!name) {
    const all = cls("NSFileManager").defaultManager().call("contentsOfDirectoryAtPath:error:", folder, null) || [];
    name = all.filter(n => /\.gif$/i.test(n) && !n.startsWith(".")).sort()[0];
    if (!name) { log("no GIF in the folder of this app"); return null; }
  }
  if (name.includes("/")) { log("the name of a file, without a folder:", name); return null; }
  if (!/\.gif$/i.test(name)) name += ".gif";
  return remoteURLClass().fileURLWithPath_(folder + "/" + name);
}

function remoteURLClass() { return cls("NSBundle").mainBundle().bundleURL().call("class"); }

function source() {
  const choice = pref("gif");
  if (LIST[choice]) return { key: LIST[choice].url, url: () => remoteURLClass().URLWithString_(LIST[choice].url), margin: LIST[choice].margin };
  if (choice === "Web address") {
    const text = String(pref("url") || "").trim();
    return { key: text, url: () => /^https:\/\/[^\/]/i.test(text) ? remoteURLClass().URLWithString_(text) : (log("not a https address:", text || "(empty)"), null), margin: 0 };
  }
  const name = String(pref("file") || "").trim();
  return { key: "file:" + name, url: () => fileURL(name), margin: 0 };
}

function show(data, from) {
  const bytes = data ? data.length() : 0;
  if (!bytes) { log("could not be read:", from.key); return false; }
  if (bytes > MAX_BYTES) { log("too large:", bytes, "bytes"); return true; }
  for (const f of ["PhotosFormats", "PhotosPlayer"]) cls("NSBundle").bundleWithPath_("/System/Library/PrivateFrameworks/" + f + ".framework").load();
  const Picture = cls("PFAnimatedImage"), Player = cls("ISAnimatedImageView");
  if (!Picture || !Player) { log("this iOS has no player for GIFs"); return true; }
  const picture = Picture.alloc().initWithData_(data);
  const px = picture && picture.frameCount() ? picture.pixelSize() : [0, 0];
  if (!(px[0] > 0 && px[1] > 0)) { log("not a picture:", from.key); return true; }
  const view = Player.alloc().initWithAnimatedImage_(picture);
  if (image) image.removeFromSuperview();
  image = view; size = px; margin = from.margin;
  place();
  anchor.addSubview_(view);
  view.setPlaying_(true);
  log("shown:", from.key, px.join("x"), picture.frameCount() + " frames,", bytes, "bytes");
  return true;
}

function load() {
  if (!anchor) return;
  const from = source(), url = from.url(), turn = ++loading;
  wanted = from.key;
  if (!url) return;
  read(url, data => {
    if (turn !== loading) return;
    if (show(data, from)) { failures = 0; return; }
    if (++failures <= 5) after(30, () => { if (turn === loading) load(); });
  });
}

function begin(tries) {
  after(1, () => {
    if (makeAnchor()) { load(); every(5, check); return; }
    if (tries > 1) begin(tries - 1);
    else { log("could not create anchor"); removeOld(); }
  });
}

after(2, () => { removeOld(); if (makeBar()) begin(10); });

onPrefs(() => {
  if (!anchor) return;
  if (source().key !== wanted) { failures = 0; load(); } else place();
});

onSwitch(on => {
  if (!win) return;
  win.setHidden_(!on);
  if (image) image.setPlaying_(on);
  if (on) { if (!anchor) begin(10); else if (source().key !== wanted || !image) load(); else place(); }
});
