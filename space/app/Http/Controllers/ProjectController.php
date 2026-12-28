<?php

namespace App\Http\Controllers;

use App\Models\Project;
use App\Models\BlogPost;
use App\Models\Service;
use App\Support\WebsiteMediaUrl;
use App\Support\PortfolioLocalization;
use Illuminate\Http\Request;

class ProjectController extends Controller
{
    /**
     * Display a listing of active projects (for the homepage portfolio section).
     */
    public function index()
    {
        $projects = Project::with([
            'service',
            'caseStudy.colors',
            'caseStudy.sections.steps',
            'caseStudy.sections.images',
            'galleryImages',
        ])
            ->where('is_active', true)
            ->orderByRaw('CASE WHEN sort_order > 0 THEN sort_order ELSE 999999 END ASC')
            ->orderByDesc('is_featured')
            ->orderByDesc('created_at')
            ->get();

        $blogPosts = BlogPost::query()
            ->select(['id', 'blog_category_id', 'title', 'slug', 'excerpt', 'cover_image', 'cover_alt', 'is_featured', 'published_at'])
            ->with('category')
            ->where('is_published', true)
            ->whereNotNull('published_at')
            ->where('published_at', '<=', now())
            ->orderByDesc('is_featured')
            ->orderByDesc('published_at')
            ->whereDoesntHave('category', fn ($query) => $query->where('slug', 'programming-stacks'))
            ->limit(3)
            ->get();

        $stackPosts = BlogPost::query()
            ->select(['id', 'slug', 'title', 'cover_image', 'cover_alt'])
            ->whereHas('category', fn ($query) => $query->where('slug', 'programming-stacks'))
            ->where('is_published', true)
            ->whereNotNull('published_at')
            ->where('published_at', '<=', now())
            ->orderBy('id')
            ->get();

        $projectsData = $projects->map(function ($p) {
            return [
                'slug' => $p->slug,
                'name' => $p->name,
                'description' => $p->description,
                'cover_image' => WebsiteMediaUrl::for($p->cover_image),
                'cover_width' => WebsiteMediaUrl::dimensionsFor($p->cover_image, 1200, 630)[0],
                'cover_height' => WebsiteMediaUrl::dimensionsFor($p->cover_image, 1200, 630)[1],
                'service' => $p->service?->title ?? '',
                'is_featured' => $p->is_featured,
                'has_case_study' => $p->has_case_study,
                'case_study' => $p->caseStudy ? [
                    'title' => $p->caseStudy->title,
                    'lead' => $p->caseStudy->lead,
                    'eyebrow' => $p->caseStudy->eyebrow,
                    'client_name' => $p->caseStudy->client_name,
                    'industry' => $p->caseStudy->industry,
                    'services_provided' => $p->caseStudy->services_provided,
                    'cover_image' => WebsiteMediaUrl::for($p->caseStudy->cover_image),
                    'cover_width' => WebsiteMediaUrl::dimensionsFor($p->caseStudy->cover_image, 1200, 630)[0],
                    'cover_height' => WebsiteMediaUrl::dimensionsFor($p->caseStudy->cover_image, 1200, 630)[1],
                    'cover_caption' => $p->caseStudy->cover_caption,
                    'theme_color' => $p->caseStudy->theme_color,
                    'colors' => $p->caseStudy->colors->map(fn($c) => ['name' => $c->name, 'hex' => $c->hex])->all(),
                    'sections' => $p->caseStudy->sections->map(fn($s) => [
                        'title' => $s->title,
                        'lead' => $s->lead,
                        'eyebrow' => $s->eyebrow,
                        'index_label' => $s->index_label,
                        'band_image' => WebsiteMediaUrl::for($s->band_image),
                        'band_caption' => $s->band_caption,
                        'steps' => $s->steps->map(fn($st) => ['title' => $st->title, 'description' => $st->description, 'step_number' => $st->step_number])->all(),
                        'images' => $s->images->map(fn($img) => [
                            'path' => WebsiteMediaUrl::for($img->path),
                            'caption' => $img->caption,
                            'alt' => $img->alt,
                            'layout' => $img->layout,
                        ])->all(),
                    ])->all(),
                ] : null,
                'gallery_images' => $p->galleryImages->map(fn($img) => [
                    'path' => WebsiteMediaUrl::for($img->path),
                    'caption' => $img->caption,
                    'alt' => $img->alt,
                    'layout' => $img->layout,
                ])->all(),
            ];
        })->values()->all();
        $projectsData = PortfolioLocalization::localize($projectsData, app()->getLocale());
        $portfolioCopy = collect($projectsData)->keyBy('slug');

        $serviceIconPaths = [
            'branding' => '<path d="M11.22 20.97A9 9 0 1 1 20.8 13.87L17.3 14.2A2 2 0 0 0 16.31 14.57L14.43 15.94A1.5 1.5 0 0 0 13.86 16.77L12.75 21"/><path d="M7 11A0.75 0.75 0 1 0 8.5 11A0.75 0.75 0 1 0 7 11Z"/><path d="M9.25 7A0.75 0.75 0 1 0 10.75 7A0.75 0.75 0 1 0 9.25 7Z"/><path d="M13.75 7A0.75 0.75 0 1 0 15.25 7A0.75 0.75 0 1 0 13.75 7Z"/><path d="M16 10.5A0.75 0.75 0 1 0 17.5 10.5A0.75 0.75 0 1 0 16 10.5Z"/>',
            'marketing' => '<path d="M5 6.5L9.76 6.5A1.5 1.5 0 0 0 10.23 6.42L18.53 3.66A1.5 1.5 0 0 1 20.5 5.08L20.5 14.92A1.5 1.5 0 0 1 18.53 16.34L10.23 13.58A1.5 1.5 0 0 0 9.76 13.5L5 13.5A2 2 0 0 1 3 11.5L3 8.5A2 2 0 0 1 5 6.5Z"/><path d="M5.75 16.5L6.49 19.83A1.5 1.5 0 0 0 7.95 21L7.98 21A1.5 1.5 0 0 0 9.46 19.25L9 16.5"/>',
            'video' => '<path d="M5.5 6L12 6A3 3 0 0 1 15 9L15 15A3 3 0 0 1 12 18L5.5 18A3 3 0 0 1 2.5 15L2.5 9A3 3 0 0 1 5.5 6Z"/><path d="M18.42 9.95L19.52 9.16A1.25 1.25 0 0 1 21.5 10.18L21.5 13.82A1.25 1.25 0 0 1 19.52 14.84L18.42 14.05A1 1 0 0 1 18 13.24L18 10.76A1 1 0 0 1 18.42 9.95Z"/>',
            'packaging' => '<path d="M13 2.68L19.57 6.47A2 2 0 0 1 20.57 8.2L20.57 15.8A2 2 0 0 1 19.57 17.53L13 21.32A2 2 0 0 1 11 21.32L4.43 17.53A2 2 0 0 1 3.43 15.8L3.43 8.2A2 2 0 0 1 4.43 6.47L11 2.68A2 2 0 0 1 13 2.68Z"/><path d="M6.25 8.7L11 11.43A2 2 0 0 0 13 11.43L17.75 8.7"/><path d="M12 11.7L12 18.6"/><path d="M7.75 4.6L16.3 9.5"/>',
            'uiux' => '<path d="M5 3L8.5 3A2 2 0 0 1 10.5 5L10.5 10.5A2 2 0 0 1 8.5 12.5L5 12.5A2 2 0 0 1 3 10.5L3 5A2 2 0 0 1 5 3Z"/><path d="M15.5 3L19 3A2 2 0 0 1 21 5L21 6.5A2 2 0 0 1 19 8.5L15.5 8.5A2 2 0 0 1 13.5 6.5L13.5 5A2 2 0 0 1 15.5 3Z"/><path d="M15.5 11.5L19 11.5A2 2 0 0 1 21 13.5L21 19A2 2 0 0 1 19 21L15.5 21A2 2 0 0 1 13.5 19L13.5 13.5A2 2 0 0 1 15.5 11.5Z"/><path d="M5 15.5L8.5 15.5A2 2 0 0 1 10.5 17.5L10.5 19A2 2 0 0 1 8.5 21L5 21A2 2 0 0 1 3 19L3 17.5A2 2 0 0 1 5 15.5Z"/>',
            'academy' => '<path d="M12.58 4.81L19.4 8.39A1.25 1.25 0 0 1 19.4 10.61L12.58 14.19A1.25 1.25 0 0 1 11.42 14.19L4.6 10.61A1.25 1.25 0 0 1 4.6 8.39L11.42 4.81A1.25 1.25 0 0 1 12.58 4.81Z"/><path d="M21.5 9.5L21.5 15"/><path d="M6.5 14.5L6.5 16A3 3 0 0 0 9.5 19L14.5 19A3 3 0 0 0 17.5 16L17.5 14.5"/>',
        ];

        // Read the small service list directly so stale shared cache values cannot
        // change the model type expected by the homepage.
        $services = Service::query()
            ->where('is_active', true)
            ->orderBy('sort_order')
            ->get();

        $structuredData = [
            '@context' => 'https://schema.org',
            '@graph' => [
                [
                    '@type' => 'Organization',
                    '@id' => 'https://flowsee.ir/#organization',
                    'name' => 'استودیو فلوسی',
                    'alternateName' => ['Flowsee', 'Flowsee Studio'],
                    'description' => 'Flowsee (استودیو فلوسی)، استودیوی طراحی برند و تجربهٔ دیجیتال در ایران.',
                    'url' => 'https://flowsee.ir/',
                    'logo' => [
                        '@type' => 'ImageObject',
                        'url' => 'https://flowsee.ir/assets/header-imgFrame17.svg',
                    ],
                    'email' => 'flowseeadmin@gmail.com',
                    'telephone' => '+989109027628',
                    'sameAs' => [
                        'https://www.instagram.com/flowsee.ir/',
                        'https://t.me/flowseeadmin',
                        'https://wa.me/989109027628',
                        'https://x.com/flowseeir',
                        'https://balad.ir/p/46T1JAasDQclgV',
                    ],
                ],
                [
                    '@type' => 'ProfessionalService',
                    '@id' => 'https://flowsee.ir/#local-business',
                    'name' => 'استودیو فلوسی',
                    'alternateName' => ['Flowsee', 'Flowsee Studio'],
                    'url' => 'https://flowsee.ir/',
                    'hasMap' => 'https://maps.app.goo.gl/kN2kZ9AkS6nGbnoC7',
                    'image' => 'https://flowsee.ir/assets/flowsee-social.jpg',
                    'logo' => 'https://flowsee.ir/assets/header-imgFrame17.svg',
                    'email' => 'flowseeadmin@gmail.com',
                    'telephone' => '+989109027628',
                    'address' => [
                        '@type' => 'PostalAddress',
                        'streetAddress' => 'مابین چهارراه عمران و بنیاد، ساختمان آرمانی، طبقه دوم',
                        'addressCountry' => 'IR',
                    ],
                    'areaServed' => [
                        '@type' => 'Country',
                        'name' => 'Iran',
                        'identifier' => 'IR',
                    ],
                    'sameAs' => [
                        'https://www.instagram.com/flowsee.ir/',
                        'https://t.me/flowseeadmin',
                        'https://wa.me/989109027628',
                        'https://x.com/flowseeir',
                        'https://balad.ir/p/46T1JAasDQclgV',
                    ],
                ],
                [
                    '@type' => 'WebSite',
                    '@id' => 'https://flowsee.ir/#website',
                    'url' => 'https://flowsee.ir/',
                    'name' => 'استودیو فلوسی',
                    'alternateName' => ['Flowsee', 'flowsee.ir'],
                    'publisher' => ['@id' => 'https://flowsee.ir/#organization'],
                    'inLanguage' => 'fa-IR',
                ],
                [
                    '@type' => 'WebPage',
                    '@id' => 'https://flowsee.ir/#webpage',
                    'url' => 'https://flowsee.ir/',
                    'name' => 'استودیو فلوسی (Flowsee) | طراحی برند و تجربهٔ دیجیتال',
                    'description' => 'Flowsee (استودیو فلوسی)؛ استودیوی طراحی برند و تجربهٔ دیجیتال. طراحی هویت بصری، بازاریابی دیجیتال و توسعهٔ نرم‌افزار.',
                    'isPartOf' => ['@id' => 'https://flowsee.ir/#website'],
                    'about' => ['@id' => 'https://flowsee.ir/#local-business'],
                    'inLanguage' => 'fa-IR',
                ],
            ],
        ];

        $isEnglish = app()->getLocale() === 'en';
        $pageUrl = $isEnglish ? 'https://flowsee.ir/en' : 'https://flowsee.ir/';
        $pageTitle = $isEnglish ? 'Flowsee Studio | Brand Design & Digital Experiences' : 'استودیو فلوسی (Flowsee) | طراحی برند و تجربهٔ دیجیتال';
        $pageDescription = $isEnglish ? 'Flowsee is a design studio in Iran creating brand identities, digital products and experiences that help businesses grow.' : 'Flowsee (استودیو فلوسی)؛ استودیوی طراحی برند و تجربهٔ دیجیتال. طراحی هویت بصری، بازاریابی دیجیتال و توسعهٔ نرم‌افزار.';
        $structuredData['@graph'][3] = array_merge($structuredData['@graph'][3], [
            '@id' => $pageUrl.'#webpage', 'url' => $pageUrl, 'name' => $pageTitle,
            'description' => $pageDescription, 'inLanguage' => $isEnglish ? 'en' : 'fa-IR',
        ]);

        return view('home', compact('projects', 'projectsData', 'portfolioCopy', 'blogPosts', 'stackPosts', 'services', 'serviceIconPaths', 'structuredData', 'pageUrl', 'pageTitle', 'pageDescription'));
    }

    /**
     * Serve the portfolio data as an external, cacheable script.
     */
    public function projectsData()
    {
        $projects = Project::with([
            'service',
            'caseStudy.colors',
            'caseStudy.sections.steps',
            'caseStudy.sections.images',
            'galleryImages',
        ])
            ->where('is_active', true)
            ->orderByRaw('CASE WHEN sort_order > 0 THEN sort_order ELSE 999999 END ASC')
            ->orderByDesc('is_featured')
            ->orderByDesc('created_at')
            ->get();

        $blogPosts = BlogPost::query()
            ->select(['id', 'blog_category_id', 'title', 'slug', 'excerpt', 'cover_image', 'cover_alt', 'is_featured', 'published_at'])
            ->with('category')
            ->where('is_published', true)
            ->whereNotNull('published_at')
            ->where('published_at', '<=', now())
            ->orderByDesc('is_featured')
            ->orderByDesc('published_at')
            ->whereDoesntHave('category', fn ($query) => $query->where('slug', 'programming-stacks'))
            ->limit(3)
            ->get();

        $stackPosts = BlogPost::query()
            ->select(['id', 'slug', 'title', 'cover_image', 'cover_alt'])
            ->whereHas('category', fn ($query) => $query->where('slug', 'programming-stacks'))
            ->where('is_published', true)
            ->whereNotNull('published_at')
            ->where('published_at', '<=', now())
            ->orderBy('id')
            ->get();

        $projectsData = $projects->map(function ($p) {
            return [
                'slug' => $p->slug,
                'name' => $p->name,
                'description' => $p->description,
                'cover_image' => WebsiteMediaUrl::for($p->cover_image),
                'cover_width' => WebsiteMediaUrl::dimensionsFor($p->cover_image, 1200, 630)[0],
                'cover_height' => WebsiteMediaUrl::dimensionsFor($p->cover_image, 1200, 630)[1],
                'service' => $p->service?->title ?? '',
                'is_featured' => $p->is_featured,
                'has_case_study' => $p->has_case_study,
                'case_study' => $p->caseStudy ? [
                    'title' => $p->caseStudy->title,
                    'lead' => $p->caseStudy->lead,
                    'eyebrow' => $p->caseStudy->eyebrow,
                    'client_name' => $p->caseStudy->client_name,
                    'industry' => $p->caseStudy->industry,
                    'services_provided' => $p->caseStudy->services_provided,
                    'cover_image' => WebsiteMediaUrl::for($p->caseStudy->cover_image),
                    'cover_width' => WebsiteMediaUrl::dimensionsFor($p->caseStudy->cover_image, 1200, 630)[0],
                    'cover_height' => WebsiteMediaUrl::dimensionsFor($p->caseStudy->cover_image, 1200, 630)[1],
                    'cover_caption' => $p->caseStudy->cover_caption,
                    'theme_color' => $p->caseStudy->theme_color,
                    'colors' => $p->caseStudy->colors->map(fn($c) => ['name' => $c->name, 'hex' => $c->hex])->all(),
                    'sections' => $p->caseStudy->sections->map(fn($s) => [
                        'title' => $s->title,
                        'lead' => $s->lead,
                        'eyebrow' => $s->eyebrow,
                        'index_label' => $s->index_label,
                        'band_image' => WebsiteMediaUrl::for($s->band_image),
                        'band_caption' => $s->band_caption,
                        'steps' => $s->steps->map(fn($st) => ['title' => $st->title, 'description' => $st->description, 'step_number' => $st->step_number])->all(),
                        'images' => $s->images->map(fn($img) => [
                            'path' => WebsiteMediaUrl::for($img->path),
                            'caption' => $img->caption,
                            'alt' => $img->alt,
                            'layout' => $img->layout,
                        ])->all(),
                    ])->all(),
                ] : null,
                'gallery_images' => $p->galleryImages->map(fn($img) => [
                    'path' => WebsiteMediaUrl::for($img->path),
                    'caption' => $img->caption,
                    'alt' => $img->alt,
                    'layout' => $img->layout,
                ])->all(),
            ];
        })->values()->all();
        $projectsData = PortfolioLocalization::localize($projectsData, app()->getLocale());
        return response(
            'window.projectsData = '.json_encode($projectsData, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT).';',
            200,
            ['Content-Type' => 'application/javascript; charset=utf-8']
        );
    }

    /**
     * Display the specified case study.
     */
    public function show(string $slug)
    {
        $project = Project::with([
            'service',
            'caseStudy',
            'caseStudy.sections',
            'caseStudy.sections.steps',
            'caseStudy.sections.images',
            'caseStudy.colors',
        ])
            ->where('slug', $slug)
            ->where('is_active', true)
            ->where('has_case_study', true)
            ->firstOrFail();

        $caseStudy = $project->caseStudy;

        if (! $caseStudy || ! $caseStudy->is_published) {
            abort(404);
        }

        if (request()->routeIs('projects.show.en')) {
            return redirect()->route('projects.show', $project->slug, 301);
        }


        $pageUrl = 'https://flowsee.ir' . route('projects.show', $project->slug, false);
        $pageTitle = $caseStudy->meta_title ?: $caseStudy->title . ' | استودیو فلوسی';
        $pageDescription = $caseStudy->meta_description ?: $caseStudy->lead;
        $imageUrl = \App\Support\WebsiteMediaUrl::for($caseStudy->cover_image);
        $structuredData = [
            '@context' => 'https://schema.org',
            '@graph' => [
                [
                    '@type' => 'Organization',
                    '@id' => 'https://flowsee.ir/#organization',
                    'name' => 'استودیو فلوسی',
                    'alternateName' => ['Flowsee', 'Flowsee Studio'],
                    'url' => 'https://flowsee.ir/',
                    'logo' => ['@type' => 'ImageObject', 'url' => 'https://flowsee.ir/assets/header-imgFrame17.svg'],
                    'email' => 'flowseeadmin@gmail.com',
                    'telephone' => '+989109027628',
                    'sameAs' => [
                        'https://www.instagram.com/flowsee.ir/',
                        'https://t.me/flowseeadmin',
                        'https://wa.me/989109027628',
                        'https://x.com/flowseeir',
                        'https://balad.ir/p/46T1JAasDQclgV',
                    ],
                ],
                [
                    '@type' => 'ProfessionalService',
                    '@id' => 'https://flowsee.ir/#local-business',
                    'name' => 'استودیو فلوسی',
                    'alternateName' => ['Flowsee', 'Flowsee Studio'],
                    'url' => 'https://flowsee.ir/',
                    'hasMap' => 'https://maps.app.goo.gl/kN2kZ9AkS6nGbnoC7',
                    'image' => 'https://flowsee.ir/assets/flowsee-social.jpg',
                    'logo' => 'https://flowsee.ir/assets/header-imgFrame17.svg',
                    'email' => 'flowseeadmin@gmail.com',
                    'telephone' => '+989109027628',
                    'address' => [
                        '@type' => 'PostalAddress',
                        'streetAddress' => 'مابین چهارراه عمران و بنیاد، ساختمان آرمانی، طبقه دوم',
                        'addressCountry' => 'IR',
                    ],
                    'areaServed' => ['@type' => 'Country', 'name' => 'Iran', 'identifier' => 'IR'],
                    'sameAs' => [
                        'https://www.instagram.com/flowsee.ir/',
                        'https://t.me/flowseeadmin',
                        'https://wa.me/989109027628',
                        'https://x.com/flowseeir',
                        'https://balad.ir/p/46T1JAasDQclgV',
                    ],
                ],
                [
                    '@type' => 'WebSite',
                    '@id' => 'https://flowsee.ir/#website',
                    'url' => 'https://flowsee.ir/',
                    'name' => 'استودیو فلوسی',
                    'alternateName' => ['Flowsee', 'flowsee.ir'],
                    'publisher' => ['@id' => 'https://flowsee.ir/#organization'],
                    'inLanguage' => 'fa-IR',
                ],
                [
                    '@type' => 'BreadcrumbList',
                    '@id' => $pageUrl . '#breadcrumb',
                    'itemListElement' => [
                        ['@type' => 'ListItem', 'position' => 1, 'name' => 'خانه', 'item' => 'https://flowsee.ir/'],
                        ['@type' => 'ListItem', 'position' => 2, 'name' => 'نمونه‌کارها', 'item' => 'https://flowsee.ir/#portfolio'],
                        ['@type' => 'ListItem', 'position' => 3, 'name' => $caseStudy->title, 'item' => $pageUrl],
                    ],
                ],
                [
                    '@type' => 'WebPage',
                    '@id' => $pageUrl . '#webpage',
                    'url' => $pageUrl,
                    'name' => $pageTitle,
                    'description' => $pageDescription,
                    'isPartOf' => ['@id' => 'https://flowsee.ir/#website'],
                    'breadcrumb' => ['@id' => $pageUrl . '#breadcrumb'],
                    'primaryImageOfPage' => ['@type' => 'ImageObject', 'url' => $imageUrl],
                    'inLanguage' => 'fa-IR',
                ],
                [
                    '@type' => 'Article',
                    '@id' => $pageUrl . '#article',
                    'headline' => $caseStudy->title,
                    'description' => $pageDescription,
                    'image' => [$imageUrl],
                    'mainEntityOfPage' => ['@id' => $pageUrl . '#webpage'],
                    'publisher' => ['@id' => 'https://flowsee.ir/#organization'],
                    'author' => ['@id' => 'https://flowsee.ir/#organization'],
                    'about' => $caseStudy->client_name,
                    'articleSection' => $caseStudy->industry,
                    'inLanguage' => 'fa-IR',
                ],
            ],
        ];

        return view('case-study', compact('project', 'caseStudy', 'pageUrl', 'pageTitle', 'pageDescription', 'structuredData'));
    }
}
