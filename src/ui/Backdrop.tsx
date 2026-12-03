// Fundo das telas de menu: o mapa escolhido, vivo, com uma partida entre
// bots correndo devagar na área livre à direita da placa.
import { useEffect, useRef } from 'react';
import { LocalHost } from '../app/host';
import { loadMap } from '../app/maps';
import { presetForMap } from '../game/config/rules';
import { createGame } from '../game/engine/create';
import { MapView } from '../render/mapview';

export function Backdrop({ mapId, reducedMotion, onError }: { mapId: string; reducedMotion: boolean; onError?: (msg: string) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<MapView | null>(null);
  const demo = useRef<LocalHost | null>(null);

  useEffect(() => {
    const v = new MapView(canvas.current!, {});
    v.setUI({ mode: 'menu', showLabels: false, reducedMotion });
    v.drift = true;
    view.current = v;
    return () => { v.destroy(); view.current = null; demo.current?.stop(); demo.current = null; };
  }, [reducedMotion]);

  useEffect(() => {
    let cancel = false;
    loadMap(mapId).then((map) => {
      if (cancel || !view.current) return;
      demo.current?.stop();
      const preset = presetForMap(map.playable.length);
      const game = createGame(map, {
        mapId, humanName: '', humanStyle: 0, bots: preset.bots + 1, seed: 7, difficulty: 'normal',
        timeLimitMin: 0, dominationShare: 0.9, allianceVictory: false,
      });
      const host = new LocalHost(game);
      // ritmo normal: a demonstração é só fundo, não precisa correr
      host.speed = 1;
      host.start();
      demo.current = host;
      view.current.timeFn = () => host.renderTime();
      view.current.setGame(game);
      // o mapa aparece na área livre, à direita da placa
      const wide = window.innerWidth > 760;
      const free = wide ? window.innerWidth - Math.min(600, window.innerWidth * 0.45) : window.innerWidth;
      const s = Math.min(free / (map.width * 0.8), window.innerHeight / (map.height * 0.8));
      view.current.scale = s;
      view.current.driftShift = wide ? (window.innerWidth - free) / 2 : 0;
      view.current.cx = map.width / 2 - view.current.driftShift / s;
      view.current.cy = map.height / 2;
    }).catch((e: Error) => onError?.(e.message));
    return () => { cancel = true; };
  }, [mapId, reducedMotion]); // eslint-disable-line react-hooks/exhaustive-deps

  return <canvas ref={canvas} className="mapa fundo" aria-hidden />;
}
