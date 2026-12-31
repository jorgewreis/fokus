<?php

namespace Tests\Feature;

use App\Support\PublishedLawOffers;
use Tests\TestCase;

class PublicMarketingCopyTest extends TestCase
{
    public function test_public_pages_follow_the_approved_marketing_copy(): void
    {
        $this->get('https://www.fokuscloud.com.br/')->assertOk();
        $home = file_get_contents(public_path('index.html'));
        $this->assertStringContainsString('Produtos digitais para rotinas que precisam de ordem.', $home);
        $this->assertStringContainsString('Em desenvolvimento', $home);
        $this->assertStringContainsString('Conhecer o Fokus Law', $home);
        $this->assertStringNotContainsString('Mais liberdade para grandes conquistas', $home);

        $this->get('https://www.fokuscloud.com.br/produtos/fokus-law')->assertOk();
        $law = file_get_contents(public_path('marketing/products/fokus-law.html'));
        $this->assertStringContainsString('Controle interno para quem responde pelo processo', $law);
        $this->assertStringContainsString('Contatos, processos e expedições em um sistema modular para advocacia, unidades judiciais e órgãos públicos. Participe do beta com seis meses gratuitos.', $law);
        $this->assertStringContainsString('Integração com o DataJud', $law);
        $this->assertStringContainsString('Arquivamento de processos', $law);
        $this->assertStringContainsString('Fokus Law sob medida', $law);
        $this->assertStringNotContainsString('78%', $law);
        $this->assertStringNotContainsString('Pesquisa, indicadores', $law);

        // Cada módulo tem a sua página, e a principal traz o resumo com o link (Jorge, 30/12/2026).
        foreach (['contatos', 'processos', 'expedicoes'] as $module) {
            $this->assertStringContainsString('href="/produtos/fokus-law/'.$module.'"', $law);
            $this->get('https://www.fokuscloud.com.br/produtos/fokus-law/'.$module)->assertOk();
            $page = file_get_contents(public_path("marketing/products/fokus-law-{$module}.html"));
            $this->assertStringContainsString('O que não faz', $page);
            $this->assertStringContainsString('com dados fictícios', $page);
            $this->assertStringContainsString('href="/produtos/fokus-law#beta"', $page);
            $this->assertStringNotContainsString('Ilhéus', $page);
            $this->get('https://www.fokuscloud.com.br/sitemap.xml')->assertSee('https://www.fokuscloud.com.br/produtos/fokus-law/'.$module, false);
        }

        $plans = $this->get('https://www.fokuscloud.com.br/produtos/fokus-law/planos')->assertOk();
        $plans->assertSee('Controle interno para quem responde pelo processo', false);
        $plans->assertSee('Testar no beta', false);
        $plans->assertSee('<span class="lw-pilot">Em piloto</span>', false);
        foreach ([$law, (string) $plans->getContent()] as $page) {
            $this->assertStringNotContainsString('autorização de quem responde por eles', $page);
            foreach (['advocacia', 'judicial', 'orgao_publico'] as $profile) {
                $this->assertStringContainsString('data-law-offer="'.$profile.'"', $page);
            }
        }
        $plans->assertDontSee('Ilhéus', false);
        $plans->assertDontSee('Módulos avulsos', false);
        $plans->assertDontSee('Assinatura Personalizada', false);
        $plans->assertDontSee('Conecte processos, pessoas, prazos e atividades', false);
        $filled = app(PublishedLawOffers::class)->fill($law, [
            ['code' => 'advocacia-profissional', 'name' => 'Advocacia Profissional', 'segment' => 'advocacia', 'monthly_amount' => 89.9],
            ['code' => 'advocacia-essencial', 'name' => 'Advocacia <Essencial>', 'segment' => 'advocacia', 'monthly_amount' => 49.9],
            ['code' => 'judicial-essencial', 'name' => 'Essencial', 'segment' => 'setor_publico', 'audience' => 'judiciario', 'monthly_amount' => 39.9, 'module_codes' => ['fokus-law-contatos-judiciario']],
        ]);
        $this->assertStringContainsString("<strong>R$\u{00A0}49,90</strong><small>a partir de, por mês</small>", $filled);
        $this->assertStringContainsString("<strong>R$\u{00A0}39,90</strong><small>por mês</small>", $filled);
        $this->assertStringContainsString('href="/produtos/fokus-law/planos?plano=judicial-essencial#composicao"', $filled);
        $this->assertStringContainsString('Advocacia &lt;Essencial&gt;', $filled);
        $this->assertStringContainsString('Sem plano publicado no momento.', $filled);
        $this->assertStringNotContainsString('Consultando o preço', $filled);

        $this->get('https://www.fokuscloud.com.br/produtos/fokus-lead')->assertOk();
        $lead = file_get_contents(public_path('marketing/products/fokus-lead.html'));
        $this->assertStringContainsString('Em desenvolvimento', $lead);
        $this->assertStringContainsString('Um CRM imobiliário desenhado a partir da rotina de quem atende.', $lead);
        $this->assertStringContainsString('Os planos serão publicados quando o produto estiver disponível.', $lead);
        $this->assertStringContainsString('O que estamos desenhando', $lead);
        $this->assertStringNotContainsString('Entrar no Fokus Lead', $lead);
        $this->assertStringNotContainsString('decisões mais inteligentes', $lead);

        $this->get('https://www.fokuscloud.com.br/produtos/fokus-law/sob-medida')->assertOk();
        $custom = file_get_contents(public_path('marketing/products/fokus-law-sob-medida.html'));
        $this->assertStringContainsString('Solicitar proposta', $custom);
        $this->assertStringContainsString('código, dados e operação isolados', $custom);
        $this->assertStringNotContainsString('Ilhéus', $custom);
        $this->assertStringNotContainsString('Vara', $custom);

        $this->get('https://www.fokuscloud.com.br/sitemap.xml')
            ->assertSee('https://www.fokuscloud.com.br/produtos/fokus-law/sob-medida', false);
        $this->assertStringNotContainsString(
            'Assinatura Personalizada',
            file_get_contents(public_path('marketing/products/fokus-law-plans.js'))
        );
    }
}
