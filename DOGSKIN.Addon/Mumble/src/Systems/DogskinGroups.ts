// DOGSKIN voice groups.
//  - Only operators (admins) create and manage groups (group menu item, group mic, or /dogskin:groups):
//    add anyone, kick anyone, pick the leader, delete the group.
//  - Admins always carry a group mic. Everyone else gets one when an admin adds them to a group and loses it
//    when they are kicked / leave / the group is deleted (see DogskinMic.MaintainItems).
//  - Members talk to the group with the group mic item; the group hears them anywhere in the world.
//  - A player is in at most one group. Up to 8 groups (one voice-server bitmask bit each).
import {Player, world} from "@minecraft/server";
import {ActionFormData, ModalFormData} from "@minecraft/server-ui";

const STORE_KEY = "dogskin:groups";
const MAX_GROUPS = 8;

export interface VoiceGroup {
    id: number; // 0..7 -> bitmask 0x0100 << id
    name: string;
    leader: string; // player id
    members: string[]; // player ids (leader included)
    names: Record<string, string>; // player id -> last known name
}

export function GroupBit(group: VoiceGroup): number {
    return 0x0100 << group.id;
}

export function IsOperator(player: Player): boolean {
    try {
        const p = player as unknown as { playerPermissionLevel?: number, commandPermissionLevel?: number };
        if (p.playerPermissionLevel === 2) return true; // PlayerPermissionLevel.Operator
        if (typeof p.commandPermissionLevel === "number" && p.commandPermissionLevel >= 1) return true;
    } catch {
        //Do Nothing
    }
    return false;
}

export class DogskinGroups {
    private _cache: VoiceGroup[] | undefined;

    // ---------------------------------------------------------------- storage
    public All(): VoiceGroup[] {
        if (this._cache) return this._cache;
        try {
            const raw = world.getDynamicProperty(STORE_KEY);
            const parsed = typeof raw === "string" ? JSON.parse(raw) : [];
            this._cache = Array.isArray(parsed) ? parsed : [];
        } catch {
            this._cache = [];
        }
        return this._cache;
    }

    private Save() {
        world.setDynamicProperty(STORE_KEY, JSON.stringify(this.All()));
    }

    public Of(playerId: string): VoiceGroup | undefined {
        return this.All().find(g => g.members.includes(playerId));
    }

    private CanManage(player: Player, _group: VoiceGroup): boolean {
        return IsOperator(player);
    }

    private Create(leader: Player, name: string): VoiceGroup | undefined {
        const used = new Set(this.All().map(g => g.id));
        let id = 0;
        while (used.has(id) && id < MAX_GROUPS) id++;
        if (id >= MAX_GROUPS) return undefined;
        this.RemoveFromAll(leader.id);
        const group: VoiceGroup = {id, name, leader: leader.id, members: [leader.id], names: {[leader.id]: leader.name}};
        this.All().push(group);
        this.Save();
        return group;
    }

    private RemoveFromAll(playerId: string) {
        for (const g of this.All()) g.members = g.members.filter(m => m !== playerId);
        this._cache = this.All().filter(g => g.members.length > 0);
        for (const g of this._cache) if (!g.members.includes(g.leader)) g.leader = g.members[0];
    }

    private Add(group: VoiceGroup, player: Player) {
        this.RemoveFromAll(player.id);
        const live = this.All().find(g => g.id === group.id);
        if (!live) return;
        live.members.push(player.id);
        live.names[player.id] = player.name;
        this.Save();
    }

    private Kick(group: VoiceGroup, playerId: string) {
        const live = this.All().find(g => g.id === group.id);
        if (!live) return;
        live.members = live.members.filter(m => m !== playerId);
        if (live.members.length === 0) this._cache = this.All().filter(g => g.id !== live.id);
        else if (!live.members.includes(live.leader)) live.leader = live.members[0];
        this.Save();
    }

    private Delete(group: VoiceGroup) {
        this._cache = this.All().filter(g => g.id !== group.id);
        this.Save();
    }

    private static NameOf(group: VoiceGroup, playerId: string): string {
        const online = world.getAllPlayers().find(p => p.id === playerId);
        return online?.name ?? group.names[playerId] ?? "?";
    }

    // ---------------------------------------------------------------- menus
    /** Operator menu: list groups, create a group. */
    public async ShowMainMenu(player: Player): Promise<void> {
        if (!IsOperator(player)) return this.ShowMyGroup(player);
        const groups = this.All();
        const form = new ActionFormData().title("§l§cDOG§eSKIN§r §r- กลุ่มเสียง").body("เลือกกลุ่ม หรือสร้างกลุ่มใหม่");
        for (const g of groups) form.button(`${g.name}\n§8${g.members.length} คน · หัวหน้า ${DogskinGroups.NameOf(g, g.leader)}`);
        form.button("§a+ สร้างกลุ่มใหม่");
        const res = await form.show(player);
        if (res.canceled || res.selection === undefined) return;
        if (res.selection < groups.length) return this.ShowGroup(player, groups[res.selection]);

        if (groups.length >= MAX_GROUPS) return;
        const nameRes = await new ModalFormData()
            .title("สร้างกลุ่มเสียง")
            .textField("ชื่อกลุ่ม", "เช่น ทีมแดง", {defaultValue: `กลุ่ม ${groups.length + 1}`})
            .show(player);
        if (nameRes.canceled || !nameRes.formValues) return;
        const name = String(nameRes.formValues[0] ?? "").trim().slice(0, 24) || `กลุ่ม ${groups.length + 1}`;
        const created = this.Create(player, name);
        if (created) await this.ShowGroup(player, created);
    }

    /** Menu for the player's own group (from sneaking + using the group mic). */
    public async ShowMyGroup(player: Player): Promise<void> {
        const group = this.Of(player.id);
        if (!group) {
            if (IsOperator(player)) return this.ShowMainMenu(player);
            await new ActionFormData().title("§l§cDOG§eSKIN§r §r- กลุ่มเสียง").body("คุณยังไม่ได้อยู่ในกลุ่มเสียง\nให้แอดมินดึงคุณเข้ากลุ่มก่อน").button("ปิด").show(player);
            return;
        }
        if (this.CanManage(player, group)) return this.ShowGroup(player, group);

        const res = await new ActionFormData()
            .title(`§6${group.name}`)
            .body(group.members.map(m => `${m === group.leader ? "§e★ " : "§f• "}${DogskinGroups.NameOf(group, m)}`).join("\n"))
            .button("§cออกจากกลุ่ม")
            .button("ปิด")
            .show(player);
        if (!res.canceled && res.selection === 0) this.Kick(group, player.id);
    }

    private async ShowGroup(player: Player, group: VoiceGroup): Promise<void> {
        const live = this.All().find(g => g.id === group.id);
        if (!live || !this.CanManage(player, live)) return;
        const op = IsOperator(player);
        const form = new ActionFormData()
            .title(`§6${live.name}`)
            .body(live.members.map(m => `${m === live.leader ? "§e★ " : "§f• "}${DogskinGroups.NameOf(live, m)}`).join("\n"))
            .button("§a+ ดึงคนเข้ากลุ่ม")
            .button("§c- เตะออกจากกลุ่ม");
        if (op) form.button("ตั้งหัวหน้ากลุ่ม");
        form.button("§4ลบกลุ่ม");
        const res = await form.show(player);
        if (res.canceled || res.selection === undefined) return;
        const action = op ? res.selection : (res.selection >= 2 ? res.selection + 1 : res.selection);

        switch (action) {
            case 0: {
                const candidates = world.getAllPlayers().filter(p => !live.members.includes(p.id));
                if (candidates.length === 0) return this.ShowGroup(player, live);
                const pick = new ActionFormData().title("ดึงใครเข้ากลุ่ม").body("คนที่อยู่กลุ่มอื่นจะถูกย้ายมากลุ่มนี้");
                for (const c of candidates) {
                    const other = this.Of(c.id);
                    pick.button(other ? `${c.name}\n§8ตอนนี้อยู่ ${other.name}` : c.name);
                }
                const r = await pick.show(player);
                if (!r.canceled && r.selection !== undefined) this.Add(live, candidates[r.selection]);
                return this.ShowGroup(player, live);
            }
            case 1: {
                const others = live.members.filter(m => m !== player.id || op);
                if (others.length === 0) return this.ShowGroup(player, live);
                const pick = new ActionFormData().title("เตะใครออก");
                for (const m of others) pick.button(DogskinGroups.NameOf(live, m));
                const r = await pick.show(player);
                if (!r.canceled && r.selection !== undefined) this.Kick(live, others[r.selection]);
                return this.All().some(g => g.id === live.id) ? this.ShowGroup(player, live) : undefined;
            }
            case 2: {
                const pick = new ActionFormData().title("ใครเป็นหัวหน้า");
                for (const m of live.members) pick.button(DogskinGroups.NameOf(live, m));
                const r = await pick.show(player);
                if (!r.canceled && r.selection !== undefined) {
                    live.leader = live.members[r.selection];
                    this.Save();
                }
                return this.ShowGroup(player, live);
            }
            case 3: {
                const confirm = await new ActionFormData().title(`ลบ ${live.name}?`).button("§4ลบเลย").button("ยกเลิก").show(player);
                if (!confirm.canceled && confirm.selection === 0) this.Delete(live);
                return;
            }
        }
    }
}
