// The privacy notice at the start of every form, written from the organisation's settings
// (Studio → Team → Privacy notice). Used by the form app and by Studio's preview, so both say the same.
// English and Kiswahili; other languages use the English text.
(function (root) {
  var T = {
    en: {
      summary: function (c) { return "Privacy: your answers are collected by " + c + "."; },
      more: "How your answers are used",
      who: function (c) { return c + " is responsible for the answers collected with this form (the data controller)."; },
      use: "Your answers are used only for this survey and are stored securely in the European Union (Ireland).",
      where: "We also note which link you used and roughly where your answers were sent from: your town, from your phone's network, or your phone's location if you allow it, rounded to about 100 metres.",
      keep: function (m) { return m ? "They are kept for " + months(m, "en") + " and then deleted." : "They are kept until the survey team deletes them."; },
      rights: function (x) { return "You can ask to see, correct or delete your answers, or complain about how they are used, by contacting " + x + "."; },
    },
    sw: {
      summary: function (c) { return "Faragha: majibu yako yanakusanywa na " + c + "."; },
      more: "Jinsi majibu yako yanavyotumika",
      who: function (c) { return c + " ndio wenye jukumu la majibu yanayokusanywa kwa fomu hii (msimamizi wa data)."; },
      use: "Majibu yako yanatumika kwa utafiti huu tu na yanahifadhiwa kwa usalama katika Umoja wa Ulaya (Ireland).",
      where: "Pia tunaandika kiungo ulichotumia na takriban mahali majibu yako yalipotumwa kutoka: mji wako, kutoka mtandao wa simu yako, au mahali simu yako ilipo ukiruhusu, kwa makadirio ya takriban mita 100.",
      keep: function (m) { return m ? "Yanahifadhiwa kwa " + months(m, "sw") + " kisha yanafutwa." : "Yanahifadhiwa hadi timu ya utafiti itakapoyafuta."; },
      rights: function (x) { return "Unaweza kuomba kuona, kusahihisha au kufuta majibu yako, au kulalamika kuhusu jinsi yanavyotumika, kwa kuwasiliana na " + x + "."; },
    },
  };
  function months(m, lang) {
    if (m % 12 === 0) { var y = m / 12; return lang === "sw" ? "miaka " + y : y + (y === 1 ? " year" : " years"); }
    return lang === "sw" ? "miezi " + m : m + (m === 1 ? " month" : " months");
  }
  // p: { controller, contact, retentionMonths, notice }. Returns null until the notice is set up.
  function notice(p, lang) {
    if (!p || !p.controller) return null;
    var t = T[lang] || T.en;
    var paras = [t.who(p.controller), t.use + " " + t.where + " " + t.keep(p.retentionMonths), t.rights(p.contact)];
    if (p.notice) paras.push(p.notice);
    return { summary: t.summary(p.controller), more: t.more, paragraphs: paras };
  }
  root.SVPrivacyNotice = notice;
  root.SVPrivacyMonths = months;
})(typeof window !== "undefined" ? window : globalThis);
