# App da TV em LG webOS

Pacote `.ipk` da mesma interface de `tv/`, para TVs LG. **Nenhum arquivo de `tv/` muda.** O empacotador copia a interface e acrescenta três arquivos só no pacote webOS.

Validado fisicamente numa LG 50UP7550PSF (webOS TV 6.x, Chromium 79) em 09/12/2026: pareamento, busca do PC, biblioteca, navegação pelo controle e pelo Magic Remote, Configurações, diálogo "Como jogar?", troca para a entrada HDMI do PC, "Jogo ao fundo" e saída com Voltar.

## Gerar e instalar

```powershell
npm install -g @webos-tools/cli           # CLI oficial da LG
node scripts/Empacotar-WebOS.mjs          # gera outputs/com.streemu.play_<versão>_all.ipk
ares-setup-device -a minha-tv -i "host=IP_DA_TV" -i "port=9922" -i "username=prisoner"
ares-novacom --device minha-tv --getkey   # passphrase exibida no app Developer Mode
ares-install -d minha-tv outputs/com.streemu.play_0.28.5_all.ipk
ares-launch  -d minha-tv com.streemu.play
```

A versão vem de `tv/config.xml`. Use `--stage-only` para só preparar `outputs/webos-staging`.

## O que o pacote acrescenta

| Arquivo | Papel |
| --- | --- |
| `webos-adapter.js` | Entra no lugar de `$WEBAPIS/webapis/webapis.js`. Implementa, com serviços Luna, os pontos `tizen.*`/`webapis.*` que `platform.js` e `app.js` usam. |
| `flex-gap.js` | `gap` em contêineres flex só existe a partir do Chromium 84. Reproduz o espaçamento com margens e só liga quando o navegador não suporta. |
| `webos.css` | Barra de rolagem discreta nos painéis e símbolo de Voltar legível (a fonte do webOS desenha "↩" muito pequeno). |

O empacotador também converte o CSS copiado para o Chromium 79: `inset` vira `top/right/bottom/left`, e cada seletor com `:focus-visible` vira uma regra própria. Em navegador antigo, `:focus-visible` invalidaria a regra inteira e levaria junto o destaque `.controller-focused` do controle.

## Correspondência Tizen → webOS

| Uso no app | Tizen | webOS |
| --- | --- | --- |
| IP da TV (busca do PC) | `webapis.network.getIp` | `com.palm.connectionmanager/getStatus` |
| Entradas HDMI com cabo | `systeminfo VIDEOSOURCE` | `com.webos.service.eim/getAllInputStatus` (`hdmiPlugIn`) |
| Entrada atual | `tvwindow.getSource` | `com.webos.service.eim/getCurrentInput` |
| Abrir o HDMI do PC | `tizen.application.launch('org.tizen.tv-viewer')` | `applicationManager/launch` com `com.webos.app.hdmiN` |
| Jogo ao fundo | `tvwindow.show(... 'BEHIND')` | `<video>` com `ext://hdmi:N` (`service/webos-external`) atrás da página |
| Painel 4K | `productinfo.isUdPanelSupported` | `tv.systemproperty/getSystemInfo` (`UHD`) |
| Sair | `getCurrentApplication().exit()` | `window.close()` |
| Tecla Voltar | 10009 | 461 (convertida para 10009 antes do app ver o evento) |

## Limites

- **Stream (Moonlight):** o motor de `tv/stream-engine` é o Moonlight compilado para o player WASM da Samsung e não roda no webOS. O app mostra Stream como indisponível, como faz quando o motor falta. Cabo (HDMI) funciona.
- **Modo desenvolvedor:** apps instalados assim dependem da sessão do Developer Mode. Renove a sessão no app Developer Mode antes de ela expirar, ou o app é removido da TV.
- Os textos do app ainda dizem "TV Samsung" em alguns lugares. Eles vêm de `tv/` e foram mantidos sem alteração.
