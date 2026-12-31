<?php
/**
 * Plugin Name:       NExT Related Posts Query Block
 * Description:       Displays related posts that share the same categories and taxonomies as the current post. Works like a Query Loop with inner blocks.
 * Version:           0.4.4
 * Requires at least: 6.3
 * Requires PHP:      7.0
 * Author:            NExT-Season, WordPress Telex
 * Author URI:        https://next-season.net
 * License:           GPLv2 or later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:       next-related-posts-query
 *
 * @package NextRelatedPostsQuery
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Registers the block using the metadata loaded from the `block.json` file.
 */
if ( ! function_exists( 'next_related_posts_query_block_init' ) ) {
	/**
	 * Registers the block types using metadata from block.json files.
	 */
	function next_related_posts_query_block_init() {
		register_block_type( __DIR__ . '/build/' );
		register_block_type( __DIR__ . '/build/post-template/' );
	}
}
add_action( 'init', 'next_related_posts_query_block_init' );

/**
 * When the unitone theme is active, disable the standard blockGap control for
 * next/post-template via the theme layer of theme.json. The unitone "gap" control
 * (supports.unitone.gap) handles spacing instead.
 */
if ( ! function_exists( 'next_related_posts_query_disable_block_gap_for_unitone' ) ) {
	/**
	 * Disables the standard blockGap control for next/post-template when unitone is active.
	 *
	 * @param WP_Theme_JSON_Data $theme_json The theme-level theme.json data object.
	 * @return WP_Theme_JSON_Data
	 */
	function next_related_posts_query_disable_block_gap_for_unitone( $theme_json ) {
		$theme = wp_get_theme();
		if (
			'unitone' !== $theme->get_stylesheet() &&
			'unitone' !== $theme->get_template()
		) {
			return $theme_json;
		}

		return $theme_json->update_with(
			array(
				'version'  => 3,
				'settings' => array(
					'blocks' => array(
						'next/post-template' => array(
							'spacing' => array(
								'blockGap' => false,
							),
						),
					),
				),
			)
		);
	}
}
add_filter( 'wp_theme_json_data_theme', 'next_related_posts_query_disable_block_gap_for_unitone' );

/**
 * REST API endpoint for fetching related posts in the editor.
 */
if ( ! function_exists( 'next_related_posts_query_register_rest_route' ) ) {
	/**
	 * Registers the REST API route for fetching related posts in the editor.
	 */
	function next_related_posts_query_register_rest_route() {
		register_rest_route(
			'next-related-posts-query/v1',
			'/related/(?P<post_id>\d+)',
			array(
				'methods'             => 'GET',
				'callback'            => 'next_related_posts_query_rest_callback',
				'permission_callback' => function () {
					return current_user_can( 'edit_posts' );
				},
				'args'                => array(
					'post_id'    => array(
						'required'          => true,
						'validate_callback' => function ( $param ) {
							return is_numeric( $param );
						},
					),
					'per_page'   => array(
						'default'           => 3,
						'sanitize_callback' => 'absint',
						'validate_callback' => function ( $param ) {
							return is_numeric( $param ) && (int) $param > 0 && (int) $param <= 12;
						},
					),
					'post_type'  => array(
						'default'           => '',
						'sanitize_callback' => 'sanitize_key',
					),
					'taxonomies' => array(
						'default'           => '',
						'sanitize_callback' => 'sanitize_text_field',
					),
					'orderby'    => array(
						'default'           => 'date',
						'sanitize_callback' => 'sanitize_key',
						'validate_callback' => function ( $param ) {
							return in_array( $param, array( 'date', 'title' ), true );
						},
					),
					'order'      => array(
						'default'           => 'DESC',
						'sanitize_callback' => 'sanitize_text_field',
						'validate_callback' => function ( $param ) {
							return in_array( strtoupper( (string) $param ), array( 'ASC', 'DESC' ), true );
						},
					),
				),
			)
		);
	}
}
add_action( 'rest_api_init', 'next_related_posts_query_register_rest_route' );

if ( ! function_exists( 'next_related_posts_query_rest_callback' ) ) {
	/**
	 * REST API callback for returning related posts.
	 *
	 * @param WP_REST_Request $request The REST request object.
	 * @return WP_REST_Response
	 */
	function next_related_posts_query_rest_callback( $request ) {
		$post_id          = (int) $request->get_param( 'post_id' );
		$per_page         = (int) $request->get_param( 'per_page' );
		$post_type_param  = $request->get_param( 'post_type' );
		$taxonomies_param = $request->get_param( 'taxonomies' );
		$allowed_orderby  = array( 'date', 'title' );
		$orderby_param    = $request->get_param( 'orderby' );
		$query_orderby    = in_array( $orderby_param, $allowed_orderby, true ) ? $orderby_param : 'date';
		$order_param      = $request->get_param( 'order' );
		$query_order      = 'ASC' === strtoupper( (string) $order_param ) ? 'ASC' : 'DESC';
		$post             = get_post( $post_id );

		// Do not reveal anything about posts the user cannot read (e.g. other users' drafts).
		if ( ! $post || ! current_user_can( 'read_post', $post_id ) ) {
			return new WP_REST_Response( array(), 200 );
		}

		// Determine post type to query. Only viewable post types are allowed, as in core's Query Loop.
		$query_post_type = ! empty( $post_type_param ) && is_post_type_viewable( $post_type_param )
			? $post_type_param
			: $post->post_type;

		if ( ! is_post_type_viewable( $query_post_type ) ) {
			return new WP_REST_Response( array(), 200 );
		}

		// Parse selected taxonomies.
		$allowed_taxonomies = array();
		if ( ! empty( $taxonomies_param ) ) {
			$allowed_taxonomies = array_map( 'sanitize_key', explode( ',', $taxonomies_param ) );
		}

		$tax_query = next_related_posts_query_build_tax_query( $post_id, $allowed_taxonomies );

		if ( empty( $tax_query ) ) {
			return new WP_REST_Response( array(), 200 );
		}

		$args = array(
			'post_type'      => $query_post_type,
			'post_status'    => 'publish',
			'posts_per_page' => $per_page,
			'post__not_in'   => array( $post_id ),
			'tax_query'      => $tax_query, // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_tax_query
			'orderby'        => $query_orderby,
			'order'          => $query_order,
		);

		$query = new WP_Query( $args );
		$posts = array();

		foreach ( $query->posts as $related_post ) {
			$thumbnail = get_the_post_thumbnail_url( $related_post->ID, 'medium' );
			$posts[]   = array(
				'id'        => $related_post->ID,
				'title'     => get_the_title( $related_post->ID ),
				'excerpt'   => wp_trim_words( get_the_excerpt( $related_post ), 20 ),
				'date'      => get_the_date( '', $related_post ),
				'link'      => get_permalink( $related_post->ID ),
				'thumbnail' => $thumbnail ? $thumbnail : '',
			);
		}

		return new WP_REST_Response( $posts, 200 );
	}
}

if ( ! function_exists( 'next_related_posts_query_build_tax_query' ) ) {
	/**
	 * Builds a tax_query array for finding related posts.
	 *
	 * @param int   $post_id            The source post ID.
	 * @param array $allowed_taxonomies Optional. Limit to these taxonomy slugs. Empty = use all.
	 * @return array
	 */
	function next_related_posts_query_build_tax_query( $post_id, $allowed_taxonomies = array() ) {
		$post = get_post( $post_id );

		if ( ! $post ) {
			return array();
		}

		$tax_query = array();

		if ( ! empty( $allowed_taxonomies ) ) {
			// Use the specified taxonomies directly. This supports cross-post-type matching
			// where the target post type may have different taxonomies than the current post.
			foreach ( $allowed_taxonomies as $taxonomy_slug ) {
				$taxonomy = get_taxonomy( $taxonomy_slug );
				if ( ! $taxonomy || ! $taxonomy->public ) {
					continue;
				}

				$terms = wp_get_post_terms( $post_id, $taxonomy_slug, array( 'fields' => 'ids' ) );

				if ( ! is_wp_error( $terms ) && ! empty( $terms ) ) {
					$tax_query[] = array(
						'taxonomy' => $taxonomy_slug,
						'field'    => 'term_id',
						'terms'    => $terms,
					);
				}
			}
		} else {
			// No taxonomy filter specified: use all public taxonomies of the current post's type.
			$taxonomies = get_object_taxonomies( $post->post_type, 'objects' );

			foreach ( $taxonomies as $taxonomy ) {
				if ( ! $taxonomy->public ) {
					continue;
				}

				$terms = wp_get_post_terms( $post_id, $taxonomy->name, array( 'fields' => 'ids' ) );

				if ( ! is_wp_error( $terms ) && ! empty( $terms ) ) {
					$tax_query[] = array(
						'taxonomy' => $taxonomy->name,
						'field'    => 'term_id',
						'terms'    => $terms,
					);
				}
			}
		}

		if ( count( $tax_query ) > 1 ) {
			$tax_query['relation'] = 'OR';
		}

		return $tax_query;
	}
}
