export const themes = {
  sunset: "Sunset lodge",
  frost: "Frost peaks",
  ember: "Ember crater",
  bloom: "Cherry grove",
  amethyst: "Crystal caves",
  harbor: "Lighthouse bay",
};

export function nextTheme(servers) {
  const keys = Object.keys(themes);
  return (
    keys.find((key) => !servers.some((server) => server.theme === key)) ??
    keys[servers.length % keys.length]
  );
}
