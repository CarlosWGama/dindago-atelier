import { useRef, useState, type ChangeEvent } from 'react';
import { api, enderecoDoArquivo, ErroDaApi } from '../api/cliente';
import { mensagemDoErro } from './useAuth';
import { Botao, Entrada } from './ui';

/** Lado maior da foto: nítida no site e leve para carregar. */
const LADO_MAXIMO = 2000;
/**
 * Teto do arquivo enviado. O nginx de produção recusa corpos acima de 1 MB
 * (client_max_body_size padrão); 900 KB deixa folga para o envelope do envio.
 */
const TAMANHO_ALVO = 900 * 1024;
/** Da melhor para a mais leve: para na primeira que couber no teto. */
const TENTATIVAS = [
  { lado: 2000, qualidade: 0.85 },
  { lado: 2000, qualidade: 0.72 },
  { lado: 1600, qualidade: 0.72 },
  { lado: 1280, qualidade: 0.7 },
];

/**
 * Reduz fotos grandes (as de celular passam fácil de 5 MB) antes do envio.
 * JPEG, WebP e PNG viram JPEG (PNG grande ganha fundo branco no lugar da
 * transparência); PNG pequeno, SVG e AVIF seguem como vieram. Se o navegador
 * não conseguir ler a imagem, envia o original e o servidor decide.
 */
async function prepararFoto(arquivo: File): Promise<File> {
  if (!['image/jpeg', 'image/webp', 'image/png'].includes(arquivo.type)) return arquivo;

  try {
    const bitmap = await createImageBitmap(arquivo);
    const maior = Math.max(bitmap.width, bitmap.height);
    if (maior <= LADO_MAXIMO && arquivo.size <= TAMANHO_ALVO) {
      bitmap.close();
      return arquivo;
    }

    let menor: Blob | null = null;
    for (const { lado, qualidade } of TENTATIVAS) {
      const escala = Math.min(1, lado / maior);
      const tela = document.createElement('canvas');
      tela.width = Math.round(bitmap.width * escala);
      tela.height = Math.round(bitmap.height * escala);
      const pincel = tela.getContext('2d');
      if (!pincel) break;
      pincel.fillStyle = '#ffffff';
      pincel.fillRect(0, 0, tela.width, tela.height);
      pincel.drawImage(bitmap, 0, 0, tela.width, tela.height);

      const blob = await new Promise<Blob | null>((ok) => tela.toBlob(ok, 'image/jpeg', qualidade));
      if (blob && (!menor || blob.size < menor.size)) menor = blob;
      if (blob && blob.size <= TAMANHO_ALVO) break;
    }
    bitmap.close();

    if (!menor || menor.size >= arquivo.size) return arquivo;
    const nome = arquivo.name.replace(/\.[^.]+$/, '') + '.jpg';
    return new File([menor], nome, { type: 'image/jpeg' });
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
      aoMudar(enderecoDoArquivo(url));
      setMensagem({ tipo: 'ok', texto: 'Foto enviada. Agora toque em Salvar para aplicar no site.' });
    } catch (e) {
      // 413 vem do nginx em HTML, não da API: sem isto apareceria "Resposta inesperada".
      const texto =
        e instanceof ErroDaApi && e.status === 413
          ? 'Esta foto é grande demais para o servidor. Tente outra foto ou uma versão menor.'
          : mensagemDoErro(e);
      setMensagem({ tipo: 'erro', texto });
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
