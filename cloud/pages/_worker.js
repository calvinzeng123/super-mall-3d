// 正式站（Cloudflare Pages）上的一小段转发：wss://yunlan-mall.pages.dev/mp/room/<码> → 房间服务器 yunlan-mall-rooms（服务绑定 ROOMS）。
// 为什么：房间服务器自己的地址是 *.workers.dev，不少网络（尤其国内）连不上；页面能打开，同一个域名下的联机就连得上。
// _routes.json 只让 /mp/* 走这里，网页和贴图还是纯静态，不占函数次数。升级成 WebSocket 以后消息不再经过这段代码。
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/mp/')) return env.ASSETS.fetch(request);
    if (!env.ROOMS) return new Response('rooms not bound', { status: 503 });
    url.pathname = url.pathname.slice(3);
    return env.ROOMS.fetch(new Request(url, request));
  },
};
