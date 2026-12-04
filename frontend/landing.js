const appRoutes = new Set([
  '#guest', '#wallet', '#market', '#calculator', '#sell', '#activity', '#more',
  '#settings', '#profile', '#security', '#identity', '#display', '#notifications', '#rewards', '#help', '#admin', '#banking'
]);
const params = new URLSearchParams(location.search);
if (appRoutes.has(location.hash) || params.has('ref')) {
  location.replace('/app' + location.search + location.hash);
}
