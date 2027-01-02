# SEO Vitrine - Checklist de Deploy

## Pré-requisitos
- [ ] Domínio configurado na Vercel
- [ ] `SITE_URL=https://<dominio>` nas envs da Vercel
- [ ] `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` nas envs
- [ ] Migração `24_seo_vitrine.sql` aplicada no Supabase produção
- [ ] Edge functions S8/S9/S10 re-deployed se necessário

## Pós-deploy (Vercel production URL)
- [ ] `https://<dominio>/` retorna 200 com title "QR Mesa Cardápio"
- [ ] `https://<dominio>/robots.txt` contém `Allow: /` + `Disallow: /app/` + `Sitemap: https://<dominio>/sitemap.xml`
- [ ] `https://<dominio>/sitemap.xml` lista `/`, `/planos`, `/cadastro`, `/termos`, `/privacidade` e cardápios publicados
- [ ] Google Search Console: adicionar propriedade, enviar sitemap, inspecionar `/` e `/planos`
- [ ] Rich Results Test: validar `/casa-do-patio` (Restaurant + Product), `/planos` (SoftwareApplication)
- [ ] Merchant Center: cadastrar feed `https://<dominio>/merchant/products.xml`, verificar erros
- [ ] QR Codes impressos: testar `/casa-do-patio/mesa/4` abre (SPA legada ou Next.js conforme fase)
- [ ] Login/cadastro funcionam via Next.js
- [ ] Painel `/app` ainda servido pela SPA legada (Fase 2)

## Rollback
- Reverter deploy Vercel para versão anterior
- Nenhuma migração SQL destrutiva (apenas additive)