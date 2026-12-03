// Fundo das telas de menu: o mapa escolhido, parado, com as facções de uma
// partida de demonstração já espalhadas e uma bandeirinha em cada capital.
import { useEffect, useRef } from 'react';
import { loadMap } from '../app/maps';
import { presetForMap } from '../game/config/rules';
import { createGame } from '../game/engine/create';
import { advance } from '../game/engine/step';
import { MapView } from '../render/mapview';

export function Backdrop({ mapId, onError }: { mapId: string; reducedMotion?: boolean; onError?: (msg: string) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<MapView | null>(null);

  useEffect(() => {
    const v = new MapView(canvas.current!, {});
    v.setUI({ mode: 'menu', showLabels: false, reducedMotion: true });
    view.current = v;
    return () => { v.destroy(); view.current = null; };
  }, []);

  useEffect(() => {
    let cancel = false;
    loadMap(mapId).then((map) => {
      if (cancel || !view.current) return;
      const preset = presetForMap(map.playable.length);
      const game = createGame(map, {
        mapId, humanName: '', humanStyle: 0, bots: preset.bots + 1, seed: 7, difficulty: 'normal',
        timeLimitMin: 0, dominationShare: 0.9, allianceVictory: false,
      });
      // um começo de partida, calculado de uma vez e congelado: o fundo não
      // gasta processador enquanto o jogador escolhe as opções
      advance(game, map.playable.length > 1000 ? 25 : 70);
      game.state.disputes = [];
      game.state.transfers = [];
      const v = view.current;
      v.timeFn = () => game.state.timeS;
      v.setGame(game);
      const frame = () => {
        // o mapa aparece na área livre, à direita da placa
        const wide = window.innerWidth > 760;
        const free = wide ? window.innerWidth - Math.min(600, window.innerWidth * 0.45) : window.innerWidth;
        const s = Math.min(free / (map.width * 0.86), window.innerHeight / (map.height * 0.86));
        v.scale = s;
        v.cx = map.width / 2 - (wide ? (window.innerWidth - free) / 2 : 0) / s;
        v.cy = map.height / 2;
        v.invalidate();
      };
      frame();
      window.addEventListener('resize', frame);
      cleanup = () => window.removeEventListener('resize', frame);
    }).catch((e: Error) => onError?.(e.message));
    let cleanup = () => {};
    return () => { cancel = true; cleanup(); };
  }, [mapId]); // eslint-disable-line react-hooks/exhaustive-deps

  return <canvas ref={canvas} className="mapa fundo" aria-hidden />;
}
