"""Tamanhos do ícone que a Microsoft Store e o Windows pedem no pacote MSIX.

O Windows escolhe o arquivo pelo nome (escala da tela ou tamanho exato), e sem
eles amplia a imagem menor, que fica borrada no menu Iniciar e na barra de
tarefas. Refazer só quando o ícone mudar:  python scripts/msix/icons.py
"""
from pathlib import Path
from PIL import Image

raiz = Path(__file__).resolve().parents[2]
destino = Path(__file__).with_name('Assets')
fonte = Image.open(raiz / 'graphic_files/app_and_file_icons/app_icon.png').convert('RGBA')
desenho = fonte.crop(fonte.getbbox())


def gravar(nome, lado, ocupa):
    """O desenho centrado num quadrado de `lado` pixels, tomando a parte `ocupa` dele."""
    escala = lado * ocupa / max(desenho.size)
    menor = desenho.resize([max(1, round(m * escala)) for m in desenho.size], Image.LANCZOS)
    tela = Image.new('RGBA', (lado, lado))
    tela.paste(menor, ((lado - menor.width) // 2, (lado - menor.height) // 2))
    tela.save(destino / f'{nome}.png', optimize=True)


destino.mkdir(exist_ok=True)
for nome, lado, ocupa in ('Square150x150Logo', 150, .66), ('Square44x44Logo', 44, .94), ('StoreLogo', 50, .94):
    for escala in 100, 125, 150, 200, 400:
        gravar(f'{nome}.scale-{escala}', round(lado * escala / 100), ocupa)
for lado in 16, 24, 32, 48, 256:
    gravar(f'Square44x44Logo.targetsize-{lado}', lado, .96)
    gravar(f'Square44x44Logo.targetsize-{lado}_altform-unplated', lado, .96)
    # Barra de tarefas clara.
    gravar(f'Square44x44Logo.targetsize-{lado}_altform-lightunplated', lado, .96)
