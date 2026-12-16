# encoding: UTF-8
# Offline unit test for SketchUp Builder, Selection, and Client (runs on system Ruby without SketchUp).

require 'json'

module Geom
  class Vector3d
    attr_reader :x, :y, :z
    def initialize(x, y, z)
      @x, @y, @z = x.to_f, y.to_f, z.to_f
    end
  end
  class Point3d
    attr_reader :x, :y, :z
    def initialize(x, y, z)
      @x, @y, @z = x.to_f, y.to_f, z.to_f
    end
    def distance(other)
      Math.sqrt((@x - other.x)**2 + (@y - other.y)**2 + (@z - other.z)**2)
    end
    def transform(_t)
      self
    end
  end
end

module Sketchup
  class Color
    attr_reader :r, :g, :b
    def initialize(r, g, b); @r, @g, @b = r, g, b; end
  end
  class Layer
    attr_accessor :name, :color
    def initialize(name); @name = name; end
  end
  class Layers
    def initialize; @map = {}; end
    def [](k); @map[k]; end
    def add(k); @map[k] ||= Layer.new(k); end
    def size; @map.size; end
  end
  class Material
    attr_accessor :name, :color, :alpha
    def initialize(name); @name = name; end
  end
  class Materials
    def initialize; @map = {}; end
    def [](k); @map[k]; end
    def add(k); @map[k] ||= Material.new(k); end
    def size; @map.size; end
  end
  class Edge
    attr_accessor :layer, :start, :end
    def initialize(a, b); @start = Struct.new(:position).new(a); @end = Struct.new(:position).new(b); end
    def faces; []; end
  end
  class Face
    attr_accessor :layer, :material, :back_material, :normal, :height
    def initialize(pts); @pts = pts; @normal = Geom::Vector3d.new(0, 0, 1); @valid = true; end
    def valid?; @valid; end
    def reverse!; @normal = Geom::Vector3d.new(0, 0, -@normal.z); end
    def pushpull(h); @height = h; end
    def outer_loop
      Struct.new(:vertices).new(@pts.map { |p| Struct.new(:position).new(p) })
    end
  end
  class Text
    attr_accessor :layer, :text, :point
    def initialize(t, p); @text, @point = t, p; end
  end
  class Entities
    def initialize; @items = []; end
    def each(&b); @items.each(&b); end
    def length; @items.length; end
    def add_group
      g = Group.new(@items)
      @items << g
      g
    end
    def add_face(pts)
      f = Face.new(pts)
      @items << f
      f
    end
    def add_edges(pts)
      out = []
      (0...(pts.length - 1)).each do |i|
        e = Edge.new(pts[i], pts[i + 1])
        @items << e
        out << e
      end
      out
    end
    def add_text(txt, pt)
      t = Text.new(txt, pt)
      @items << t
      t
    end
  end
  class Group
    attr_accessor :name, :layer
    attr_reader :entities
    def initialize(parent_list)
      @parent_list = parent_list
      @entities = Entities.new
      @attrs = {}
      @valid = true
    end
    def valid?; @valid; end
    def erase!; @valid = false; @parent_list.delete(self); end
    def set_attribute(d, k, v); (@attrs[d] ||= {})[k] = v; end
    def get_attribute(d, k); (@attrs[d] || {})[k]; end
    def transformation; nil; end
  end
  class Model
    attr_reader :entities, :layers, :materials, :selection
    def initialize
      @entities = Entities.new
      @layers = Layers.new
      @materials = Materials.new
      @selection = []
    end
    def start_operation(_n, _d); end
    def commit_operation; end
    def abort_operation; end
  end
end

require File.expand_path('../archplan_bridge/client', __dir__)
require File.expand_path('../archplan_bridge/builder', __dir__)
require File.expand_path('../archplan_bridge/selection', __dir__)

scene_path = File.expand_path('../../sample_scene.json', __dir__)
scene = ArchPlan::Bridge::Client.load_scene_file(scene_path)
model = Sketchup::Model.new
stats = ArchPlan::Bridge::Builder.build(model, scene, nil, true)
raise "Expected 6 groups, got #{stats['groups']}" unless stats['groups'] == 6
raise "Expected 7 prisms, got #{stats['prisms']}" unless stats['prisms'] == 7
raise "Expected 5 plines, got #{stats['plines']}" unless stats['plines'] == 5
raise "Expected 4 texts, got #{stats['texts']}" unless stats['texts'] == 4
raise "Expected 0 skipped, got #{stats['skipped']}" unless stats['skipped'] == 0

# Rebuild mass only -> should remove 1 old group and recreate it
stats2 = ArchPlan::Bridge::Builder.build(model, scene, ['mass'], true)
raise "Expected 1 removed on rebuild, got #{stats2['removed']}" unless stats2['removed'] == 1
raise "Expected 3 mass prisms, got #{stats2['prisms']}" unless stats2['prisms'] == 3
raise "Expected 6 top-level groups after rebuild, got #{model.entities.length}" unless model.entities.length == 6

# Test selection export on a built group
first_group = nil
model.entities.each { |e| first_group = e if e.is_a?(Sketchup::Group) && e.get_attribute('archplan', 'group_id') == 'mass' }
model.selection.push(first_group)
sel = ArchPlan::Bridge::Selection.collect(model)
raise "Expected 3 faces in mass selection, got #{sel['polylines'].length}" unless sel['polylines'].length == 3

puts "SketchUp fake_sketchup_test PASSED: #{stats.inspect}, rebuild=#{stats2['removed']}, sel=#{sel['polylines'].length} polylines"
