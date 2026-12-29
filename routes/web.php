<?php

use App\Http\Controllers\ProjectController;
use App\Http\Controllers\BlogController;
use App\Http\Controllers\SitemapController;
use Illuminate\Support\Facades\Route;

Route::get('/', [ProjectController::class, 'index'])->name('home');
Route::get('/en', [ProjectController::class, 'index'])->name('home.en');
Route::get('/en/projects/{slug}', [ProjectController::class, 'show'])->name('projects.show.en');
Route::get('/en/technology-guides/{slug}', [BlogController::class, 'show'])->name('stack-guides.show.en');
Route::get('/en/blog', [BlogController::class, 'index'])->name('blog.index.en');
Route::get('/en/blog/{slug}', [BlogController::class, 'show'])->name('blog.show.en');
Route::get('/sitemap.xml', SitemapController::class)->name('sitemap');
Route::get('/blog-sitemap.xml', [BlogController::class, 'sitemap'])->name('blog.sitemap');
Route::get('/blog', [BlogController::class, 'index'])->name('blog.index');
Route::get('/blog/{slug}', [BlogController::class, 'show'])->name('blog.show');
Route::get('/projects/{slug}', [ProjectController::class, 'show'])->name('projects.show');
Route::get('/projects-data.js', [ProjectController::class, 'projectsData'])->name('projects.data');
Route::get('/en/projects-data.js', [ProjectController::class, 'projectsData'])->name('projects.data.en');

Route::redirect('/felosi-home-before-about-v2.html', '/', 301);
Route::redirect('/felosi-home.html', '/', 301);
Route::redirect('/felosi-home-v2.html', '/', 301);
Route::redirect('/ebrahimi-case-study.html', '/projects/ebrahimi', 301);
