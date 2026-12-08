// DOGSKIN voice groups.
//  - Only operators (admins) create and manage groups (group menu item, group mic, or /dogskin:groups):
//    add anyone, kick anyone, pick the leader, delete the group.
//  - Admins always carry a group mic. Everyone else gets one when an admin adds them to a group and loses it
//    when they are kicked / leave / the group is deleted (see DogskinMic.MaintainItems).
//  - Members talk to the group with the group mic item; the group hears them anywhere in the world.
//  - A player is in at most one group. Up to 8 groups (one voice-server bitmask bit each).
import {Player, world} from "@minecraft/server";
import {ActionFormData, ModalFormData} from "@minecraft/server-ui";
import {GREEN, RED, T} from "./DogskinUi";

const STORE_KEY = "dogskin:groups";
const MAX_GROUPS = 8;
const ICON = "textures/ui/dogskin/menu/";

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
    private static Members(group: VoiceGroup): string {
        return group.members.map(m => `${m === group.leader ? "§e★ " : "§f• "}${DogskinGroups.NameOf(group, m)}`).join("\n");
    }

    /** Operator menu: list groups, create a group. */
    public async ShowMainMenu(player: Player): Promise<void> {
        if (!IsOperator(player)) return this.ShowMyGroup(player);
        const groups = this.All();
        const form = new ActionFormData().title(T("กลุ่มเสียง"));
        for (const g of groups) form.button(`${g.name}\n§8${g.members.length} คน · หัวหน้า ${DogskinGroups.NameOf(g, g.leader)}`, ICON + "group");
        if (groups.length < MAX_GROUPS) form.button(GREEN + "สร้างกลุ่มใหม่", ICON + "plus_w");
        const res = await form.show(player);
        if (res.canceled || res.selection === undefined) return;
        if (res.selection < groups.length) return this.ShowGroup(player, groups[res.selection]);

        if (groups.length >= MAX_GROUPS) return;
        const nameRes = await new ModalFormData()
            .title(T("สร้างกลุ่มเสียง"))
            .textField("ชื่อกลุ่ม", "เช่น ทีมแดง", {defaultValue: `กลุ่ม ${groups.length + 1}`})
            .submitButton("สร้างกลุ่ม")
            .show(player);
        if (nameRes.canceled || !nameRes.formValues) return this.ShowMainMenu(player);
        const typed = nameRes.formValues.find(v => typeof v === "string");
        const name = String(typed ?? "").trim().slice(0, 24) || `กลุ่ม ${groups.length + 1}`;
        const created = this.Create(player, name);
        if (created) await this.ShowGroup(player, created);
    }

    /** Menu for the player's own group (from sneaking + using the group mic). */
    public async ShowMyGroup(player: Player): Promise<void> {
        const group = this.Of(player.id);
        if (!group) {
            if (IsOperator(player)) return this.ShowMainMenu(player);
            await new ActionFormData().title(T("กลุ่มเสียง")).body("คุณยังไม่ได้อยู่ในกลุ่มเสียง").button("ปิด", ICON + "back").show(player);
            return;
        }
        if (this.CanManage(player, group)) return this.ShowGroup(player, group);

        const res = await new ActionFormData()
            .title(T(group.name))
            .body(`สมาชิก (${group.members.length})\n${DogskinGroups.Members(group)}`)
            .button(RED + "ออกจากกลุ่ม", ICON + "leave_w")
            .button("ปิด", ICON + "back")
            .show(player);
        if (!res.canceled && res.selection === 0) this.Kick(group, player.id);
    }

    private async ShowGroup(player: Player, group: VoiceGroup): Promise<void> {
        const live = this.All().find(g => g.id === group.id);
        if (!live || !this.CanManage(player, live)) return;
        const res = await new ActionFormData()
            .title(T(live.name))
            .body(`สมาชิก (${live.members.length})\n${DogskinGroups.Members(live)}`)
            .button("ดึงคนเข้ากลุ่ม", ICON + "plus")
            .button("เตะออกจากกลุ่ม", ICON + "minus")
            .button("ตั้งหัวหน้ากลุ่ม", ICON + "star")
            .button(RED + "ลบกลุ่ม", ICON + "trash_w")
            .button("ย้อนกลับ", ICON + "back")
            .show(player);
        if (res.canceled || res.selection === undefined) return;

        switch (res.selection) {
            case 0: {
                const candidates = world.getAllPlayers().filter(p => !live.members.includes(p.id));
                const pick = new ActionFormData().title(T("ดึงใครเข้ากลุ่ม"));
                for (const c of candidates) {
                    const other = this.Of(c.id);
                    pick.button(other ? `${c.name}\n§8ตอนนี้อยู่ ${other.name}` : c.name, ICON + "person");
                }
                pick.button("ย้อนกลับ", ICON + "back");
                const r = await pick.show(player);
                if (r.canceled) return;
                if (r.selection !== undefined && r.selection < candidates.length) this.Add(live, candidates[r.selection]);
                return this.ShowGroup(player, live);
            }
            case 1: {
                const others = [...live.members];
                const pick = new ActionFormData().title(T("เตะใครออก"));
                for (const m of others) pick.button(DogskinGroups.NameOf(live, m), ICON + "person");
                pick.button("ย้อนกลับ", ICON + "back");
                const r = await pick.show(player);
                if (r.canceled) return;
                if (r.selection !== undefined && r.selection < others.length) this.Kick(live, others[r.selection]);
                return this.All().some(g => g.id === live.id) ? this.ShowGroup(player, live) : this.ShowMainMenu(player);
            }
            case 2: {
                const pick = new ActionFormData().title(T("ใครเป็นหัวหน้า"));
                for (const m of live.members) {
                    const lead = m === live.leader;
                    pick.button(`${lead ? "» " : ""}${DogskinGroups.NameOf(live, m)}`, ICON + (lead ? "star" : "person"));
                }
                pick.button("ย้อนกลับ", ICON + "back");
                const r = await pick.show(player);
                if (r.canceled) return;
                if (r.selection !== undefined && r.selection < live.members.length) {
                    live.leader = live.members[r.selection];
                    this.Save();
                }
                return this.ShowGroup(player, live);
            }
            case 3: {
                const confirm = await new ActionFormData().title(T(`ลบ ${live.name}?`))
                    .button(RED + "ลบเลย", ICON + "trash_w").button("ยกเลิก", ICON + "back").show(player);
                if (confirm.canceled) return;
                if (confirm.selection === 0) {
                    this.Delete(live);
                    return this.ShowMainMenu(player);
                }
                return this.ShowGroup(player, live);
            }
            case 4:
                return this.ShowMainMenu(player);
        }
    }
}
