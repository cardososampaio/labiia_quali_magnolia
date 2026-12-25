// O mesmo servidor do desenvolvimento, sem recarregar a janela: um arquivo da
// interface salvo durante a montagem não pode interromper o passo em curso.
import { mergeConfig } from 'vite'
import base from '../../vite.config.mts'

export default mergeConfig(typeof base === 'function' ? await base({ command: 'serve', mode: 'development' }) : base, { cacheDir: 'node_modules/.vite-exemplo', server: { hmr: false, watch: null } })
