import { useRef, useState, type ChangeEvent } from 'react';
import { api } from '../api/cliente';
import { mensagemDoErro } from './useAuth';
import { Botao, Entrada } from './ui';

/** Lado maior da foto depois de reduzida: nítida no site e leve para carregar. */
const LADO_MAXIMO = 2000;
const QUALIDADE_JPEG = 0.85;
/** Abaixo disto a foto sobe como veio. */
const TAMANHO_SEM_REDUCAO = 1.5 * 1024 * 1024;

/**
 * Reduz fotos grandes (as de celular passam fácil de 5 MB) antes do envio.
 * Só mexe em JPEG e WebP: PNG pode ter transparência e SVG/AVIF seguem como vieram.
 * Se o navegador não conseguir ler a imagem, envia o original e o servidor decide.
 */
async function prepararFoto(arquivo: File): Promise<File> {
  const ehFoto = arquivo.type === 'image/jpeg' || arquivo.type === 'image/webp';
  if (!ehFoto) return arquivo;

  try {
    const bitmap = await createImageBitmap(arquivo);
    const escala = Math.min(1, LADO_MAXIMO / Math.max(bitmap.width, bitmap.height));
    if (escala === 1 && arquivo.size <= TAMANHO_SEM_REDUCAO) {
      bitmap.close();
      return arquivo;
    }

    const tela = document.createElement('canvas');
    tela.width = Math.round(bitmap.width * escala);
    tela.height = Math.round(bitmap.height * escala);
    tela.getContext('2d')?.drawImage(bitmap, 0, 0, tela.width, tela.height);
    bitmap.close();

    const blob = await new Promise<Blob | null>((ok) =>
      tela.toBlob(ok, 'image/jpeg', QUALIDADE_JPEG),
    );
    if (!blob || blob.size >= arquivo.size) return arquivo;

    const nome = arquivo.name.replace(/\.[^.]+$/, '') + '.jpg';
    return new File([blob], nome, { type: 'image/jpeg' });
  } catch {
    return arquivo;
  }
}

/** Campo de imagem: miniatura, botão "Enviar foto" e o endereço, que continua editável. */
export function CampoImagem({
  rotulo,
  valor,
  aoMudar,
}: {
  rotulo: string;
  valor: string;
  aoMudar: (url: string) => void;
}) {
  const seletor = useRef<HTMLInputElement>(null);
  const [enviando, setEnviando] = useState(false);
  const [mensagem, setMensagem] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  const [miniaturaFalhou, setMiniaturaFalhou] = useState(false);

  async function escolher(evento: ChangeEvent<HTMLInputElement>) {
    const arquivo = evento.target.files?.[0];
    // Permite escolher a mesma foto de novo depois de um erro.
    evento.target.value = '';
    if (!arquivo) return;

    setMensagem(null);
    setEnviando(true);
    try {
      const formulario = new FormData();
      formulario.append('file', await prepararFoto(arquivo));
      const { url } = await api.enviarArquivo<{ url: string }>('/upload', formulario);
      setMiniaturaFalhou(false);
      aoMudar(url);
      setMensagem({ tipo: 'ok', texto: 'Foto enviada. Agora toque em Salvar para aplicar no site.' });
    } catch (e) {
      setMensagem({ tipo: 'erro', texto: mensagemDoErro(e) });
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3">
        {valor && !miniaturaFalhou ? (
          <img
            src={valor}
            alt=""
            onError={() => setMiniaturaFalhou(true)}
            className="size-16 shrink-0 rounded-md border border-slate-200 bg-slate-50 object-cover"
          />
        ) : (
          <span className="flex size-16 shrink-0 items-center justify-center rounded-md border border-dashed border-slate-300 text-center text-[11px] leading-tight text-slate-400">
            sem foto
          </span>
        )}

        <Botao variante="neutro" disabled={enviando} onClick={() => seletor.current?.click()}>
          {enviando ? 'Enviando...' : valor ? 'Trocar foto' : 'Enviar foto'}
        </Botao>
        <input
          ref={seletor}
          type="file"
          accept="image/*"
          hidden
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => void escolher(e)}
        />
      </div>

      <Entrada
        value={valor}
        aria-label={`${rotulo}: endereço da imagem`}
        placeholder="ou cole o endereço de uma imagem"
        onChange={(e) => {
          setMiniaturaFalhou(false);
          aoMudar(e.target.value);
        }}
      />

      {mensagem && (
        <p
          role={mensagem.tipo === 'erro' ? 'alert' : 'status'}
          className={`text-xs ${mensagem.tipo === 'erro' ? 'text-red-600' : 'text-green-700'}`}
        >
          {mensagem.texto}
        </p>
      )}
    </div>
  );
}
