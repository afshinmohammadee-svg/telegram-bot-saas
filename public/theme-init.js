/* Apply cached industry + dark theme before first paint (no theme flash). */
(function () {
  var themes = {
    insurance: ["#f2f6f8", "#24758a"],
    realestate: ["#f8f5ef", "#ad7440"],
    beauty: ["#fbf7f5", "#a65f70"],
    shop: ["#f2f7fa", "#287fa8"],
    clinic: ["#f2f7fb", "#287aa8"],
    education: ["#f5f4fa", "#7663b5"],
    restaurant: ["#faf4ef", "#bd7046"],
    general: ["#f3f3f8", "#4f46a5"]
  };
  var industry = "general", mode = "light";
  try {
    industry = localStorage.getItem("telegramyar-industry-theme") || "general";
    mode = localStorage.getItem("telegramyar-theme-mode") === "dark" ? "dark" : "light";
  } catch (e) {}
  if (!themes[industry]) industry = "general";
  var root = document.documentElement;
  root.dataset.industry = industry;
  root.dataset.themeMode = mode;
  var dark = mode === "dark";
  root.style.setProperty("--portal-bg", dark ? "#101827" : themes[industry][0]);
  root.style.setProperty("--portal-accent", themes[industry][1]);
  root.style.setProperty("--portal-surface", dark ? "#182438" : "#ffffff");
  root.style.setProperty("--portal-text", dark ? "#edf2fa" : "#25263b");
  root.style.backgroundColor = dark ? "#101827" : themes[industry][0];
  root.style.colorScheme = mode;
})();
