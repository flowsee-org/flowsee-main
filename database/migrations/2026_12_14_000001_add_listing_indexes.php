<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * #31: indexes for the blog and project listing queries.
 *
 * BlogPost listing filters is_published + published_at and orders by
 * is_featured, published_at, id. Projects are listed by status/sort_order.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('blog_posts', function (Blueprint $table) {
            $table->index(['is_published', 'published_at'], 'blog_posts_published_at_index');
            $table->index(['is_featured', 'published_at'], 'blog_posts_featured_published_index');
            $table->index('blog_category_id', 'blog_posts_category_id_index');
            $table->index('views', 'blog_posts_views_index');
        });

        Schema::table('projects', function (Blueprint $table) {
            $table->index('sort_order', 'projects_sort_order_index');
        });
    }

    public function down(): void
    {
        Schema::table('blog_posts', function (Blueprint $table) {
            $table->dropIndex('blog_posts_published_at_index');
            $table->dropIndex('blog_posts_featured_published_index');
            $table->dropIndex('blog_posts_category_id_index');
            $table->dropIndex('blog_posts_views_index');
        });

        Schema::table('projects', function (Blueprint $table) {
            $table->dropIndex('projects_sort_order_index');
        });
    }
};
