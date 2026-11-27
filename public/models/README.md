# Modelos 3D das Categorias de Viaturas (GLB / GLTF)

Este diretório recebe os arquivos tridimensionais oficiais (`.glb` ou `.gltf`) por categoria de viatura.

## Convenção de Nomes Recomendada

- `5-ton.glb` — Caminhão tático 5 Ton.
- `marrua.glb` — Viatura tática 4x4 Marruá
- `veiculos-civis.glb` — Viatura administrativa / civil
- `apoio-manutencao.glb` — Viatura de apoio e manutenção

## Requisitos Técnicos dos Arquivos GLB/GLTF

1. **Apenas a viatura isolada**: sem piso, pedestal, plataforma, cenário ou luzes externas embutidas.
2. **Origem centralizada**: pivô no centro horizontal (X=0, Z=0) e base dos pneus em Y=0.
3. **Otimização móvel**: recomenda-se malha otimizada (< 5 MB, texturas até 2K, compressão Draco opcional).
4. **Vinculação**: você também pode enviar um arquivo `.glb` diretamente pela tela **Configurações > Categorias** no SIGA-PMT, sem precisar alterar o código-fonte.
