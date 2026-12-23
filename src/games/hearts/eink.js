// Hearts on the e-ink screen: the shared rounds sheet, plus shooting the moon.
// See src/eink/games.js for what a game can bring.
export const HEARTS_EINK = {
  actions: {
    moon(a, app) {
      // Fills everyone's box for the hand, so entry is done.
      const openRow = app.pk.r >= app.state().round;
      app.commit({t: 'moon', p: app.pk.p, r: app.pk.r, v: a.v, o: a.o});
      app.closePicker(openRow);
    },
  },
};
